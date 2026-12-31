// How SEC's Form N-PORT files become what the Owners panel shows. The input tables have the names and
// columns of SEC's own files, all as text.
import { QUARTERS, type OwnerFile, type StockOwners } from "../src/shared/owners.ts";

/** Where SEC lists the files. */
export const PAGE = "https://www.sec.gov/data-research/sec-markets-data/form-n-port-data-sets";
export const TABLES = ["SUBMISSION", "REGISTRANT", "FUND_REPORTED_INFO", "FUND_REPORTED_HOLDING", "IDENTIFIERS"];

const date = (column: string) => `strptime(${column}, '%d-%b-%Y')::DATE`;

/**
 * Each fund's latest report within a month of the quarter's end, $1, as funds report by their own
 * fiscal quarters. Trusts such as SPY have no series number and go by the company's.
 */
export const REPORTS = `
CREATE OR REPLACE TABLE reports AS
SELECT accession_number, fund, name, date_diff('month', $1::DATE, day)::INT AS month
FROM (
  SELECT accession_number, sub_type, ${date("filing_date")} AS filed, ${date("report_date")} AS day,
    CASE WHEN regexp_full_match(series_id, 'S[0-9]+') THEN series_id ELSE 'C' || ltrim(cik, '0') END AS fund,
    CASE WHEN upper(trim(coalesce(series_name, ''))) IN ('', 'N/A') THEN registrant_name ELSE series_name END AS name
  FROM submission JOIN fund_reported_info USING (accession_number) JOIN registrant USING (accession_number)
  WHERE sub_type IN ('NPORT-P', 'NPORT-P/A')
)
WHERE abs(date_diff('day', $1::DATE, day)) <= 33
QUALIFY row_number() OVER (PARTITION BY fund ORDER BY day DESC, filed DESC, sub_type DESC, accession_number DESC) = 1`;

/** Of the funds that give a ticker for a CUSIP, this part has to agree on it: with thousands of them some mistype. */
const AGREE = 0.9;
/** And this part of all has to use a ticker of today beside older ones; fewer may be a slip. */
const RENAMING = 0.2;
/**
 * A company abroad can have the ticker of one here: KEY is KeyCorp and, in Toronto, Keyera. Funds report the first in
 * dollars. Where hardly any does, it isn't listed here; a few report all they have in dollars. Of Royal Bank, listed in
 * both, what funds have from Toronto counts too.
 */
const IN_DOLLARS = 0.03;
/**
 * Worth less than one part in this many of the stock's price it isn't the stock: a fund's slip in the shares, rights
 * and warrants under the same ticker, or a company in Moscow written down to nothing. No split is as large.
 */
const NOTHING = 100;
/** Prices of one kind of share, in dollars, differ by less than this factor from fund to fund, a month apart or in another currency. */
const ALIKE = 1.25;

/** The tickers of today, for `POSITIONS`. */
export const listing = (symbols: readonly string[]) => `
CREATE OR REPLACE TABLE listed (symbol VARCHAR);
${symbols.length ? `INSERT INTO listed VALUES ${symbols.filter((s) => /^[A-Z.]+$/.test(s)).map((s) => `('${s}')`).join()};` : ""}`;

/** What each fund holds of each stock, how much of the fund that is, in percent, and what a share was worth in dollars. */
export const POSITIONS = `
CREATE OR REPLACE TABLE positions AS
WITH reported AS MATERIALIZED (
  SELECT TRY_CAST(currency_value AS DOUBLE) / balance::DOUBLE AS price, * REPLACE (CASE WHEN regexp_full_match(issuer_cusip, '[A-Z0-9]{9}') AND issuer_cusip NOT IN ('000000000', '999999999') THEN issuer_cusip END AS issuer_cusip)
  FROM reports JOIN fund_reported_holding USING (accession_number)
  LEFT JOIN (SELECT holding_id, max(upper(trim(identifier_isin))) AS isin FROM identifiers WHERE regexp_full_match(upper(trim(identifier_isin)), '[A-Z]{2}[A-Z0-9]{9}[0-9]') GROUP BY holding_id) USING (holding_id)
  WHERE asset_cat = 'EC' AND unit = 'NS' AND payoff_profile = 'Long' AND balance::DOUBLE > 0
), beside AS (
  SELECT isin, mode(issuer_cusip) AS cusip FROM reported WHERE isin IS NOT NULL AND issuer_cusip IS NOT NULL GROUP BY isin HAVING count(DISTINCT fund) >= 2
), abroad AS (
  -- A few may give the CUSIP of the shares in New York beside the ISIN of those at home, of which there can be five to one.
  SELECT isin, cusip FROM beside JOIN (SELECT isin, median(price) AS price FROM reported GROUP BY isin) own USING (isin)
  WHERE coalesce((SELECT median(price) FROM reported r WHERE r.issuer_cusip = beside.cusip AND r.isin IS DISTINCT FROM beside.isin) BETWEEN own.price / ${ALIKE} AND own.price * ${ALIKE}, true)
), held AS MATERIALIZED (
  -- For companies abroad most funds give no CUSIP, only an ISIN: one of here or Canada has it inside, for the others some funds give both.
  SELECT holding_id, fund, name, month, coalesce(issuer_cusip, CASE WHEN left(isin, 2) IN ('US', 'CA') THEN substr(isin, 3, 9) END, abroad.cusip, isin) AS cusip, balance::DOUBLE AS shares, coalesce(percentage::DOUBLE, 0) AS percent,
    currency_code = 'USD' AS dollars, price
  FROM reported LEFT JOIN abroad USING (isin) WHERE coalesce(issuer_cusip, isin) IS NOT NULL
), here AS (
  SELECT cusip, median(price) FILTER (dollars) AS price FROM held
  GROUP BY cusip HAVING count(DISTINCT fund) FILTER (dollars) >= ${IN_DOLLARS} * count(DISTINCT fund)
), labels AS (
  SELECT cusip, replace(replace(upper(trim(identifier_ticker)), '/', '.'), '-', '.') AS symbol,
    count(DISTINCT fund) FILTER (dollars) AS here, count(DISTINCT fund) AS everywhere
  FROM held JOIN here USING (cusip) JOIN identifiers USING (holding_id)
  GROUP BY ALL HAVING regexp_full_match(symbol, '[A-Z]{1,6}([.][A-Z])?')
), named AS (
  SELECT *, symbol IN (SELECT symbol FROM listed) AS today FROM labels
), agreed AS (
  -- After a new name funds still use the old one for months, so a ticker of today comes first: BNY, not BK. Then what
  -- those say who have it in dollars, as CCJ is CCO in Toronto; and if they say nothing, what all do.
  SELECT cusip, symbol, funds, choice FROM (
    SELECT cusip, symbol, here AS funds, 1 AS choice FROM named
    QUALIFY today AND here >= 2 AND here >= ${AGREE} * sum(here) FILTER (today) OVER (PARTITION BY cusip) AND here >= ${RENAMING} * sum(here) OVER (PARTITION BY cusip)
    UNION ALL
    SELECT cusip, symbol, here, 2 FROM named QUALIFY here >= 2 AND here >= ${AGREE} * sum(here) OVER (PARTITION BY cusip)
    UNION ALL
    SELECT cusip, symbol, everywhere, 3 FROM named QUALIFY everywhere >= 2 AND everywhere >= ${AGREE} * sum(everywhere) OVER (PARTITION BY cusip)
  ) QUALIFY row_number() OVER (PARTITION BY cusip ORDER BY choice) = 1
), stocks AS (
  -- A new CUSIP can stand beside the old one for a while; they are one stock, but a ticker used again isn't.
  -- And a ticker that only holdings abroad tell gives way to one told in dollars.
  SELECT cusip, symbol, price FROM (
    SELECT * FROM (SELECT * FROM agreed JOIN here USING (cusip) QUALIFY choice < 3 OR min(choice) OVER (PARTITION BY symbol) = 3)
    QUALIFY coalesce(price, 0) * ${NOTHING} >= coalesce(max(price) OVER (PARTITION BY symbol), 0)
  ) QUALIFY funds >= 0.1 * max(funds) OVER (PARTITION BY symbol)
)
SELECT symbol, cusip, fund, any_value(name) AS name, any_value(month) AS month, sum(shares) AS shares, sum(percent) AS percent, any_value(stocks.price) AS price
FROM held JOIN stocks USING (cusip) WHERE coalesce(held.price * ${NOTHING} >= stocks.price, true) GROUP BY symbol, cusip, fund ORDER BY symbol, cusip, fund`;

/** The quarters in which the largest holders' shares are compared. */
const COMPARED = 4;
const LARGEST = 20;

/** A ticker goes to another company now and then. Where fewer than this part of the old shares' funds have the new ones after the change, it did. */
const STAYED = 0.2;
/** Where more than this many times the funds have the new shares, those before were only the receipts in New York: of AZN funds had more in London. */
const HOME = 2;
/** Fewer funds than this say too little about that. */
const ENOUGH = 15;
/** In dollars; written down to less, as in Moscow or at a company wound up long ago, it's no holding any more. */
const WORTH_SOMETHING = "coalesce(price >= 0.001, true)";
/** A right to later payments bears the ticker too, is worth less than one part in this many, and funds have both. After a split none has old and new shares. */
const RIGHT = 3;

/**
 * Which stock of today a CUSIP is, of the positions of all quarters with their `day`, in `held`. An older name counts for
 * today's. Left out is what only has the ticker: B was Barnes before it was Barrick, and GOLD was Barrick.
 */
export const OURS = `
CREATE OR REPLACE TABLE ours AS
WITH numbered AS MATERIALIZED (SELECT cusip, symbol, fund, price, dense_rank() OVER (ORDER BY day) AS n FROM held WHERE ${WORTH_SOMETHING}),
by_quarter AS MATERIALIZED (SELECT cusip, n, any_value(symbol) AS called, count(DISTINCT fund) AS funds, any_value(price) AS price FROM numbered GROUP BY cusip, n),
today AS (SELECT cusip, arg_max(called, n) AS symbol, min(n) AS first, max(n) AS last, arg_max(price, n) AS price FROM by_quarter GROUP BY cusip),
main AS (SELECT symbol, arg_max(cusip, (n, funds)) AS main FROM by_quarter JOIN today USING (cusip) GROUP BY symbol),
others AS MATERIALIZED (
  -- The last quarter before the stock's own shares are there, or the other's last if both were, and the one after the change.
  SELECT t.cusip, t.symbol, main, m.price AS main_price, before, least(greatest(before, m.first) + 1, (SELECT max(n) FROM by_quarter)) AS after
  FROM today t JOIN main USING (symbol) JOIN today m ON m.cusip = main,
    LATERAL (SELECT CASE WHEN m.first > t.first THEN least(t.last, m.first - 1) ELSE t.last END AS before)
  WHERE t.cusip <> main
), stay AS (
  SELECT o.cusip, count(DISTINCT a.fund) AS funds, count(DISTINCT b.fund) AS stayed
  FROM others o JOIN numbered a ON a.cusip = o.cusip AND a.n = o.before
  LEFT JOIN numbered b ON b.cusip = o.main AND b.n = o.after AND b.fund = a.fund
  WHERE left(o.cusip, 6) <> left(o.main, 6) AND NOT EXISTS (SELECT 1 FROM numbered s WHERE s.cusip = o.cusip AND s.n = o.after AND s.fund = a.fund)
  GROUP BY o.cusip
), all_funds AS (
  SELECT t.symbol, n, count(DISTINCT fund) AS funds FROM numbered JOIN today t USING (cusip) GROUP BY t.symbol, n
), beside AS (
  SELECT o.cusip, q.n, any_value(q.funds) AS funds, count(DISTINCT b.fund) AS having_both
  FROM others o JOIN by_quarter q ON q.cusip = o.cusip AND q.price * ${RIGHT} < (SELECT price FROM by_quarter m WHERE m.cusip = o.main AND m.n = q.n)
  JOIN numbered a ON a.cusip = o.cusip AND a.n = q.n JOIN numbered b ON b.cusip = o.main AND b.n = q.n AND b.fund = a.fund GROUP BY o.cusip, q.n
), another AS (
  SELECT cusip FROM stay WHERE funds >= ${ENOUGH} AND stayed < ${STAYED} * funds
  UNION SELECT cusip FROM beside WHERE having_both >= 3 AND having_both >= 0.3 * funds
  UNION SELECT o.cusip FROM others o JOIN today t ON t.cusip = o.main JOIN all_funds a ON a.symbol = o.symbol AND a.n = o.before JOIN all_funds b ON b.symbol = o.symbol AND b.n = o.after
    WHERE left(o.cusip, 6) <> left(o.main, 6) AND t.first > o.before AND o.after - o.before <= 2 AND a.funds >= ${ENOUGH} AND b.funds > ${HOME} * a.funds
  -- It had the ticker while the stock itself had another.
  UNION SELECT o.cusip FROM others o JOIN by_quarter a ON a.cusip = o.cusip AND a.called = o.symbol JOIN by_quarter b ON b.cusip = o.main AND b.n = a.n AND b.called <> o.symbol
)
SELECT cusip, symbol FROM today WHERE cusip NOT IN (SELECT cusip FROM another)`;

const RENAMED = `
WITH same AS (
  SELECT day, o.symbol, fund, any_value(name) AS name, any_value(month) AS month, sum(shares) AS shares, sum(percent) AS percent
  FROM held JOIN ours o USING (cusip) WHERE ${WORTH_SOMETHING} GROUP BY day, o.symbol, fund
)`;

/**
 * Tickers that have shares of two issuers (the first six signs of a CUSIP) at clearly different prices, by quarter:
 * two companies, or one whose shares were exchanged in another ratio, as at a bank's second listing.
 */
export const SHARED = `
SELECT DISTINCT strftime(day, '%Y-%m-%d') AS day, a.symbol FROM held a JOIN held b USING (day, symbol)
WHERE left(a.cusip, 6) < left(b.cusip, 6) AND greatest(a.price, b.price) > ${ALIKE} * least(a.price, b.price) ORDER BY ALL`;
/** A few are right, and of 36 tickers it was wrong before funds' currencies told the companies apart. */
const MOST_SHARED = 10;
export function checkShared(day: string, symbols: readonly string[]): void {
  if (symbols.length) console.log(`${day}: tickers with shares of two issuers at different prices: ${symbols.join(", ")}`);
  if (symbols.length > MOST_SHARED) throw new Error(`${day}: ${symbols.length} tickers seem to have two companies' shares`);
}

export const REPORTING = "SELECT strftime(day, '%Y-%m-%d') AS day, count(DISTINCT fund)::INT AS funds FROM held GROUP BY day ORDER BY day DESC";

export const NUMBERS = `${RENAMED}
SELECT symbol, strftime(day, '%Y-%m-%d') AS day, count(*)::INT AS funds,
  [round(coalesce(sum(shares) FILTER (month < 0), 0)), round(coalesce(sum(shares) FILTER (month = 0), 0)), round(coalesce(sum(shares) FILTER (month > 0), 0))] AS shares
FROM same GROUP BY symbol, day ORDER BY symbol, day DESC`;

export const HOLDERS = `${RENAMED},
largest AS (
  SELECT symbol, fund FROM same WHERE day = (SELECT max(day) FROM held)
  QUALIFY row_number() OVER (PARTITION BY symbol ORDER BY shares DESC, fund) <= ${LARGEST}
)
SELECT symbol, fund, strftime(day, '%Y-%m-%d') AS day, name, month, round(shares) AS shares, round(percent, 2) AS percent
FROM same JOIN largest USING (symbol, fund) ORDER BY symbol, fund, day DESC`;

export interface NumberRow { symbol: string; day: string; funds: number; shares: [number, number, number] }
export interface HolderRow { symbol: string; fund: string; day: string; name: string; month: number; shares: number; percent: number }

/**
 * Whether a stock's oldest quarter is from before it was listed: funds that report a month after the quarter's end have it
 * already, the others can't. Of a stock with few funds these may be all, but then there aren't many more a quarter later.
 */
const notYet = ({ funds, shares: [before, at, after] }: NumberRow, next: NumberRow | undefined) =>
  funds >= 10 && before + at < 0.02 * after && (!next || next.funds >= 1.5 * funds);

/** The file the app reads. `quarters` are the days with the number of funds that reported, newest first. */
export function ownerFile(quarters: OwnerFile["quarters"], numbers: readonly NumberRow[], holders: readonly HolderRow[]): OwnerFile {
  const at = new Map(quarters.map(({ day }, i) => [day, i])), stocks: Record<string, StockOwners> = {};
  for (const [symbol, newestFirst] of Map.groupBy(numbers, (n) => n.symbol)) {
    const rows = notYet(newestFirst.at(-1)!, newestFirst.at(-2)) ? newestFirst.slice(0, -1) : newestFirst;
    if (!rows.length) continue;
    const stock: StockOwners = (stocks[symbol] = { funds: quarters.map(() => null), shares: quarters.map(() => null), largest: [] });
    for (const { day, funds, shares } of rows) {
      stock.funds[at.get(day)!] = funds;
      stock.shares[at.get(day)!] = shares;
    }
  }
  const compared = quarters.slice(0, COMPARED);
  for (const rows of Map.groupBy(holders, (h) => `${h.symbol} ${h.fund}`).values()) {
    const [newest] = rows as [HolderRow];
    const of = new Map(rows.map((r) => [r.day, r.shares]));
    const stock = stocks[newest.symbol], unknown = stock?.funds.indexOf(null) ?? -1;
    // Back to where nothing is known of the stock: a 0 there would say that the fund bought all it has since.
    const known = unknown < 0 ? compared : compared.slice(0, unknown);
    stock?.largest.push([newest.name, newest.month, known.map(({ day }) => of.get(day) ?? 0), newest.percent]);
  }
  for (const { largest } of Object.values(stocks)) largest.sort((a, b) => (b[2][0] ?? 0) - (a[2][0] ?? 0));
  return { quarters, stocks };
}

/** Something is wrong with a quarter that has far fewer funds or stocks than there are, or than the one beside it. */
export function checkQuarters(quarters: OwnerFile["quarters"], stocks: number): void {
  if (stocks < 3000 || quarters.some((q) => q.funds < 3000)) throw new Error("Too few funds or stocks to be all");
  quarters.slice(1).forEach(({ day, funds }, i) => {
    if (Math.max(funds, quarters[i]!.funds) > 1.3 * Math.min(funds, quarters[i]!.funds)) throw new Error(`${day} has ${funds} funds and the quarter after it ${quarters[i]!.funds}`);
  });
}

/** The newest files on SEC's page, newest first. One has the reports filed in a quarter, so those of about the end of the one before. */
export function archives(page: string): { day: string; path: string }[] {
  const found = [...page.matchAll(/href="(\/files\/[\w/-]+\/(20\d\d)q([1-4])_nport\.zip)"/g)];
  return found.map(([, path, year, quarter]) => ({ path: path!, day: new Date(Date.UTC(Number(year), (Number(quarter) - 1) * 3, 0)).toISOString().slice(0, 10) }))
    .sort((a, b) => b.day.localeCompare(a.day)).slice(0, QUARTERS);
}
