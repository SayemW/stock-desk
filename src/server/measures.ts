// Every stock's measures, kept in memory so that a screen over all of them takes a moment.
import { storedExtras } from "./bulk.ts";
import { allCompanies, announcedDays } from "./companies.ts";
import { db } from "./db.ts";
import { standings } from "./groups.ts";
import { HttpError } from "./fetch.ts";
import { readPrices } from "./pass.ts";
import { yahooShares } from "./share-counts.ts";
import { currentBase, findBases } from "../shared/bases.ts";
import { listingShares } from "../shared/groups.ts";
import { companyNumbers } from "../shared/company-numbers.ts";
import type { Grades } from "../shared/combined.ts";
import { businessScore, groupRating, letter } from "../shared/formulas.ts";
import { growthValues, meets, MEASURES, MAX_RULES, overPeriod, pack, parseKey, priceValues, ruleKey, unsteadiness, validRule, type Series } from "../shared/measures.ts";
import { volumePressure } from "../shared/pressure.ts";
import { rankMetrics } from "../shared/ratings.ts";
import type { RatingReport } from "../shared/strength.ts";
import { MIN_PRICE, MIN_VOLUME } from "../shared/reports.ts";
import { justOut, latestResults, resultsValues } from "../shared/results.ts";
import { percentChange } from "../shared/series.ts";
import type { Rule, ScreenResult, Snapshot, TableValues, StockValues, Value } from "../shared/measure-types.ts";
import type { Bar, Company, History, Row, SymbolInfo } from "../shared/types.ts";

interface Stock {
  symbol: string;
  name: string;
  series: Series;
  values: Record<string, Value>;
  /** Trailing four quarters' earnings in dollars, for the market's multiple. */
  earned: number | null;
  unsteady: number | null;
}

/** The ratings as they stand, which are ranked elsewhere. */
export interface Ranks {
  grades: Grades | null;
  prices: RatingReport;
}

let stocks = new Map<string, Stock>();
let snapshot: Snapshot = { asOf: null, updated: null };
/** The P/E of the 500 largest companies together, losses and all. */
let marketMultiple: number | null = null;

/** Quarterly changes, which a table row can also have from its own request. */
const COMPANY_ONLY = new Set(["epsChange0", "salesChange0"]);

/** How many of the largest companies stand for the market. */
const LARGEST = 500;

function fundCounts() {
  const result = new Map<string, { funds: number; change: number | null }>();
  // Owners are imported by hand, and may not have been.
  const days = db.prepare("SELECT day FROM owner_quarters ORDER BY day DESC LIMIT 2").all().map((r) => String(r.day));
  if (!days[0]) return result;
  const query = db.prepare("SELECT symbol, funds FROM owner_counts WHERE day = ?");
  const before = new Map(days[1] ? query.all(days[1]).map((r) => [String(r.symbol), Number(r.funds)]) : []);
  for (const row of query.all(days[0])) {
    const symbol = String(row.symbol), funds = Number(row.funds), was = before.get(symbol);
    result.set(symbol, { funds, change: was ? percentChange(funds, was) : null });
  }
  return result;
}

/** What is known of a stock besides its bars and figures. `announced` is its latest results day. */
type Extras = Pick<History, "firstTradeDate" | "dividends"> & { announced?: string | null };

/** A company that SEC's data doesn't have can still be worth something. */
function valueWithoutFigures(info: SymbolInfo, company: Company | undefined, price: number) {
  const shares = company || info.receipt ? null : yahooShares(info.symbol);
  return shares && { shares, marketValue: shares * price };
}

const estimates = (company: Company | undefined): Record<string, Value> => (company?.quarters.at(-1)?.epsEstimated ? { epsEstimated: true } : {});

function measure(info: SymbolInfo, bars: Bar[], company: Company | undefined, { announced, ...extras }: Extras,
  index: readonly Bar[], closes: ReadonlyMap<string, number>, intern: (day: string) => string): Stock {
  const series = pack(bars, intern);
  const base = currentBase(findBases(bars), bars);
  const price = bars.at(-1)!.close;
  const values: Record<string, Value> = {
    ...priceValues(series, closes),
    pressure: volumePressure(bars.filter((b) => !b.partial))?.grade ?? null,
    toPivot: base ? percentChange(base.pivot, price) : null,
    firstTrade: extras.firstTradeDate,
    exchange: info.exchange,
    description: company?.industry || null,
    ...estimates(company),
    ...resultsValues(latestResults(company?.quarters ?? [], announced), series),
    ...valueWithoutFigures(info, company, price),
  };
  let earned: number | null = null;
  if (company) {
    const history: History = { symbol: info.symbol, bars, splits: [], fetchedAt: "", ...extras };
    const n = companyNumbers(company, history, index, info.receipt ?? false);
    Object.assign(values, growthValues(company.quarters, company.years, Date.now()), {
      marketValue: n.marketValue, shares: n.shares, priceEarnings: n.priceEarnings, priceSales: n.priceSales,
      epsGrowth: n.epsGrowth, salesGrowth: n.salesGrowth, netMargin: n.netMargin, operatingMargin: n.operatingMargin,
      grossMargin: n.grossMargin, returnOnEquity: n.returnOnEquity, debtToEquity: n.debtToEquity, beta: n.beta,
      dividendYield: n.dividendYield,
    });
    const four = company.quarters.slice(-4);
    const recent = four.length === 4 && Date.now() - Date.parse(four[3]!.end) <= 200 * 86_400_000;
    if (recent && n.shares && four.every((q) => q.eps !== null)) earned = n.shares * four.reduce((sum, q) => sum + q.eps!, 0);
  }
  return { symbol: info.symbol, name: info.name, series, values, earned, unsteady: company ? unsteadiness(company.quarters) : null };
}

/** What the largest companies are valued at over what they earned, each company counted once. */
function multipleOf(all: Stock[], part: ReadonlyMap<string, number>): number | null {
  const value = (s: Stock) => s.values.marketValue as number;
  const largest = all
    // A price under one year's earnings is a slip in the filed figures, not a bargain.
    .filter((s) => s.earned !== null && typeof s.values.marketValue === "number" && !(value(s) < s.earned))
    .sort((a, b) => value(b) - value(a))
    .slice(0, LARGEST);
  const sum = (of: (s: Stock) => number) => largest.reduce((total, s) => total + of(s) * (part.get(s.symbol) ?? 1), 0);
  const earned = sum((s) => s.earned!);
  return largest.length === LARGEST && earned > 0 ? sum(value) / earned : null;
}

/** Every stock's measures, from the bars of each; `finish` puts them in place of the last ones. */
export function measuresBuilder(symbols: readonly SymbolInfo[], companies: ReadonlyMap<string, Company>, index: readonly Bar[]) {
  const infos = new Map(symbols.map((s) => [s.symbol, s]));
  const extras = storedExtras();
  const announced = announcedDays();
  const closes = new Map(index.map((b) => [b.time, b.close]));
  const days = new Map<string, string>();
  const intern = (day: string) => days.get(day) ?? (days.set(day, day), day);
  const next = new Map<string, Stock>();
  let asOf: string | null = null;
  return {
    add(symbol: string, bars: Bar[]) {
      if (!bars.length) return;
      next.set(symbol, measure(infos.get(symbol)!, bars, companies.get(symbol), { firstTradeDate: null, ...extras.get(symbol), announced: announced.get(symbol) }, index, closes, intern));
      const day = bars.at(-1)!.time;
      if (!asOf || day > asOf) asOf = day;
    },
    finish() {
      const funds = fundCounts();
      const steadiness = rankMetrics([...next.values()].map((s) => ({ symbol: s.symbol, steady: s.unsteady === null ? null : -s.unsteady })), ["steady"]);
      const multiple = multipleOf([...next.values()], listingShares([...next.keys()].flatMap((s) => companies.get(s) ?? [])));
      for (const stock of next.values()) {
        const pe = stock.values.priceEarnings;
        Object.assign(stock.values, {
          steadiness: steadiness.get(stock.symbol)!.steady,
          peVsMarket: typeof pe === "number" && multiple ? pe / multiple : null,
          funds: funds.get(stock.symbol)?.funds ?? null,
          fundsChange: funds.get(stock.symbol)?.change ?? null,
        });
      }
      marketMultiple = multiple;
      stocks = next;
      snapshot = { asOf, updated: new Date().toISOString() };
    },
  };
}

export async function buildMeasures(symbols: SymbolInfo[], index: Bar[]): Promise<void> {
  const names = symbols.map((s) => s.symbol);
  const builder = measuresBuilder(symbols, new Map([...allCompanies(names)].map((c) => [c.symbol, c])), index);
  await readPrices(names, [builder]);
  builder.finish();
}

/** Ranks the mean of each company's sales, margin and return ranks, once for each set of grades. */
const businessGrades = new WeakMap<Grades, Map<string, string>>();
function business(grades: Grades) {
  let found = businessGrades.get(grades);
  if (!found) {
    const means = Object.entries(grades.ranks).map(([symbol, r]) => ({ symbol, mean: businessScore([r.sales, r.margin, r.roe]) }));
    found = new Map([...rankMetrics(means, ["mean"])].flatMap(([s, r]) => (r.mean === null ? [] : [[s, letter(r.mean)] as const])));
    businessGrades.set(grades, found);
  }
  return found;
}

/** What is ranked against other stocks, and can change between builds. */
function ranked(ranks: Ranks) {
  const groups = standings();
  const lower = ranks.grades && business(ranks.grades);
  return (symbol: string): Record<string, Value> => {
    const strength = ranks.prices?.ratings[symbol];
    const standing = groups.get(symbol);
    const group = standing?.group;
    return {
      combined: ranks.grades?.strength?.combined[symbol] ?? null,
      earnings: ranks.grades?.ranks[symbol]?.earnings ?? null,
      strength12: strength?.months12 ?? null,
      strength6: strength?.months6 ?? null,
      strength3: strength?.months3 ?? null,
      business: lower?.get(symbol) ?? null,
      industryRating: group ? groupRating(group.rank, group.of) : (ranks.grades?.strength?.industry[symbol] ?? null),
      groupName: standing?.name ?? null,
      groupRank: group?.rank ?? null,
      groupCount: group?.of ?? null,
      groupRankGain: group && standing.rankBefore !== null ? standing.rankBefore - group.rank : null,
      groupReturn: group ? 100 * group.score : null,
      groupStocks: group?.members.length ?? null,
    };
  };
}

/** `of` reads one value by "id" or "id:n:unit". */
function reader(ranks: Ranks) {
  const join = ranked(ranks);
  return (stock: Stock) => {
    const joined = join(stock.symbol);
    return (key: string): Value => {
      const { measure: m, n, unit } = parseKey(key)!;
      if (m.period) return overPeriod(stock.series, m.id, n, unit);
      return (m.id in joined ? joined[m.id] : stock.values[m.id]) ?? null;
    };
  };
}

function checked(keys: unknown): string[] {
  if (!Array.isArray(keys) || keys.length > 200 || !keys.every((k) => typeof k === "string" && parseKey(k))) {
    throw new HttpError(400, "Unknown measure");
  }
  return keys;
}

const pick = ({ values }: Stock, value: (key: string) => Value, keys: string[]): Record<string, Value> =>
  ({ ...Object.fromEntries(keys.map((k) => [k, value(k)])), ...(values.epsEstimated && { epsEstimated: true }) });

export function screenStocks(input: unknown, ranks: Ranks): ScreenResult {
  const { rules, columns = [] } = (input ?? {}) as { rules?: unknown; columns?: unknown };
  if (!Array.isArray(rules) || rules.length > MAX_RULES || !rules.every(validRule)) throw new HttpError(400, "Invalid screen rules");
  const keys = [...new Set([...checked(columns), ...(rules as Rule[]).map(ruleKey)])];
  const read = reader(ranks);
  // Only stocks that traded on the latest day can be compared.
  let left = [...stocks.values()].filter((s) => s.series.time.at(-1) === snapshot.asOf).map((s) => ({ stock: s, value: read(s) }));
  const total = left.length;
  const after = (rules as Rule[]).map((rule) => {
    left = left.filter(({ value }) => meets(rule, value(ruleKey(rule))));
    return left.length;
  });
  const rows = left.map(({ stock, value }) => ({ symbol: stock.symbol, name: stock.name, values: pick(stock, value, keys) }));
  return { ...snapshot, total, after, rows };
}

/** Stocks whose results came out in the days up to the latest session, newest first, then the largest rise. */
export function justReported(): { asOf: string | null; covered: number; rows: Row[] } {
  const { asOf } = snapshot;
  const traded = [...stocks.values()].filter((s) => asOf !== null && s.series.time.at(-1) === asOf);
  const number = (s: Stock, id: string) => (typeof s.values[id] === "number" ? s.values[id] : null);
  const day = (s: Stock) => s.values.reported as string | null;
  const found = traded.filter((s) => day(s) && justOut(day(s)!, asOf!) &&
    number(s, "price")! >= MIN_PRICE && (number(s, "avgVolume") ?? 0) >= MIN_VOLUME);
  found.sort((a, b) => day(b)!.localeCompare(day(a)!) ||
    (number(b, "sinceResults") ?? -Infinity) - (number(a, "sinceResults") ?? -Infinity) || a.symbol.localeCompare(b.symbol));
  const rows = found.map((s): Row => {
    const awaiting = !s.values.resultsFiled;
    return {
      symbol: s.symbol, name: s.name, price: number(s, "price")!, change: number(s, "change"),
      volumeVsAverage: number(s, "volumeVsAverage"), offHigh: number(s, "offHigh"), yearChange: overPeriod(s.series, "changeOver", 12, "m"),
      // Until the new figures are in, the stored growth is an older quarter's.
      epsChange: awaiting ? null : number(s, "epsChange0"), salesChange: awaiting ? null : number(s, "salesChange0"),
      ...(awaiting && { awaiting }), ...(s.values.epsEstimated && { epsEstimated: true }),
    };
  });
  return { asOf, covered: traded.length, rows };
}

/**
 * Values for some stocks; those without stored prices are left out. So is a figure of a company not
 * read yet, where null would say that there is none.
 */
export function values(input: unknown, ranks: Ranks): TableValues {
  const { symbols, ids } = (input ?? {}) as { symbols?: unknown; ids?: unknown };
  if (!Array.isArray(symbols) || symbols.length > 10_000) throw new HttpError(400, "Choose symbols");
  const keys = checked(ids);
  const read = reader(ranks);
  const rows = symbols.flatMap((symbol) => {
    const stock = stocks.get(String(symbol));
    if (!stock) return [];
    const have = keys.filter((k) => !COMPANY_ONLY.has(k) || k in stock.values);
    return [{ symbol: stock.symbol, name: stock.name, values: pick(stock, read(stock), have),
      priceDay: stock.series.time.at(-1)!, partial: stock.series.partial }];
  });
  return { ...snapshot, rows };
}

/**
 * Every measure of one stock, from the prices its chart shows, so that the two agree. What needs all
 * stocks to compare with comes from the last build.
 */
export async function stockValues(symbol: string, ranks: Ranks,
  load: () => Promise<{ info: SymbolInfo; history: History; company: Company | null; index: Bar[] }>): Promise<StockValues> {
  const built = stocks.get(symbol);
  const fresh = await load().then(({ info, history, company, index }) => {
    const stock = measure(info, history.bars, company ?? undefined, { ...history, announced: announcedDays(symbol).get(symbol) }, index, new Map(index.map((b) => [b.time, b.close])), (d) => d);
    const pe = stock.values.priceEarnings;
    Object.assign(stock.values, {
      peVsMarket: typeof pe === "number" && marketMultiple ? pe / marketMultiple : null,
      steadiness: built?.values.steadiness ?? null,
      funds: built?.values.funds ?? null,
      fundsChange: built?.values.fundsChange ?? null,
    });
    return stock;
  }, (error: unknown) => {
    // Without the source, what was stored will do.
    if (built) return built;
    throw error;
  });
  const all = MEASURES.map((m) => m.id);
  return { ...snapshot, asOf: fresh.series.time.at(-1) ?? null, symbol, name: fresh.name, values: pick(fresh, reader(ranks)(fresh), all) };
}
