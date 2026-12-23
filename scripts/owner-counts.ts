// How SEC's Form N-PORT files become what the Owners panel shows. The input tables have the names and
// columns of SEC's own files, all as text.
import { QUARTERS, type FundHolding, type OwnerFile, type StockOwners } from "../src/shared/owners.ts";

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

/** What each fund holds of each stock, and how much of the fund that is, in percent. */
export const POSITIONS = `
CREATE OR REPLACE TABLE positions AS
WITH held AS MATERIALIZED (
  SELECT holding_id, fund, name, month, issuer_cusip AS cusip, balance::DOUBLE AS shares, coalesce(percentage::DOUBLE, 0) AS percent
  FROM reports JOIN fund_reported_holding USING (accession_number)
  WHERE asset_cat = 'EC' AND unit = 'NS' AND payoff_profile = 'Long' AND balance::DOUBLE > 0
    AND regexp_full_match(issuer_cusip, '[A-Z0-9]{9}') AND issuer_cusip <> '000000000'
), labels AS (
  SELECT cusip, replace(replace(upper(trim(identifier_ticker)), '/', '.'), '-', '.') AS symbol, count(DISTINCT fund) AS funds
  FROM held JOIN identifiers USING (holding_id)
  GROUP BY ALL HAVING regexp_full_match(symbol, '[A-Z]{1,6}([.][A-Z])?')
), agreed AS (
  SELECT cusip, symbol, funds FROM labels
  QUALIFY funds >= 2 AND funds >= ${AGREE} * sum(funds) OVER (PARTITION BY cusip)
), stocks AS (
  -- A new CUSIP can stand beside the old one for a while; they are one stock, but a ticker used again isn't.
  SELECT cusip, symbol FROM agreed QUALIFY funds >= 0.1 * max(funds) OVER (PARTITION BY symbol)
)
SELECT symbol, cusip, fund, any_value(name) AS name, any_value(month) AS month, sum(shares) AS shares, sum(percent) AS percent
FROM held JOIN stocks USING (cusip) GROUP BY symbol, cusip, fund ORDER BY symbol, cusip, fund`;

/** The quarters in which the largest holders' shares are compared. */
const COMPARED = 4;
const LARGEST = 20;

/** `held` has the positions of all quarters, with their `day`. An older name of a stock counts for today's. */
const RENAMED = `
WITH today AS (SELECT cusip, arg_max(symbol, day) AS symbol FROM held GROUP BY cusip),
same AS (
  SELECT day, t.symbol, fund, any_value(name) AS name, any_value(month) AS month, sum(shares) AS shares, sum(percent) AS percent
  FROM held JOIN today t USING (cusip) GROUP BY day, t.symbol, fund
)`;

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

/** The file the app reads. `quarters` are the days with the number of funds that reported, newest first. */
export function ownerFile(quarters: OwnerFile["quarters"], numbers: readonly NumberRow[], holders: readonly HolderRow[]): OwnerFile {
  const at = new Map(quarters.map(({ day }, i) => [day, i])), stocks: Record<string, StockOwners> = {};
  for (const { symbol, day, funds, shares } of numbers) {
    const stock = (stocks[symbol] ??= { funds: quarters.map(() => null), shares: quarters.map(() => null), largest: [] });
    stock.funds[at.get(day)!] = funds;
    stock.shares[at.get(day)!] = shares;
  }
  const compared = quarters.slice(0, COMPARED);
  for (const rows of Map.groupBy(holders, (h) => `${h.symbol} ${h.fund}`).values()) {
    const [newest] = rows as [HolderRow];
    const of = new Map(rows.map((r) => [r.day, r.shares]));
    const holding: FundHolding = [newest.name, newest.month, compared.map(({ day }) => of.get(day) ?? 0), newest.percent];
    stocks[newest.symbol]?.largest.push(holding);
  }
  for (const { largest } of Object.values(stocks)) largest.sort((a, b) => b[2][0]! - a[2][0]!);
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
