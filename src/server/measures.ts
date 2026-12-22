// Every stock's measures, kept in memory so that a screen over all of them takes a moment.
import { storedExtras } from "./bulk.ts";
import { allCompanies, announcedDays } from "./companies.ts";
import { db } from "./db.ts";
import { standings } from "./groups.ts";
import { HttpError } from "./fetch.ts";
import { readPrices } from "./pass.ts";
import { packer } from "./series.ts";
import { adjustedShown, allAdjustedShown } from "./shown.ts";
import { yahooShares } from "./share-counts.ts";
import { announcedBy } from "../shared/as-of.ts";
import { currentBase, findBases, PATTERNS } from "../shared/bases.ts";
import { listingShares } from "../shared/groups.ts";
import { companyNumbers, type EpsNumbers } from "../shared/company-numbers.ts";
import type { Grades } from "../shared/combined.ts";
import { groupRating } from "../shared/formulas.ts";
import { daysBefore } from "../shared/full-day.ts";
import { fullDay, growthValues, meets, MEASURES, MAX_RULES, overPeriod, parseKey, priceValues, ruleKey, unsteadiness, validRule, type Series } from "../shared/measures.ts";
import { volumePressure } from "../shared/pressure.ts";
import { rankMetrics } from "../shared/ratings.ts";
import type { Rating, RatingReport } from "../shared/strength.ts";
import { expectedResults, latestResults, resultsValues } from "../shared/results.ts";
import { percentChange } from "../shared/series.ts";
import { alike, hasAdjusted, officialOnly, withAdjusted } from "../shared/shown-eps.ts";
import { officialKey, type Rule, type ScreenResult, type Snapshot, type TableValues, type StockValues, type Value } from "../shared/measure-types.ts";
import type { AdjustedEps, Bar, Company, History, SymbolInfo } from "../shared/types.ts";

interface Stock {
  symbol: string;
  name: string;
  series: Series;
  values: Record<string, Value>;
  /** Trailing four quarters' earnings in dollars, for the market's multiple. */
  earned: number | null;
  unsteady: number | null;
}

type Standing = ReturnType<ReturnType<typeof standings>["get"]>;

/** The ratings as they stand, which are ranked elsewhere. */
export interface Ranks {
  grades: Grades | null;
  prices: RatingReport;
  /** Each stock's industry group; the current ones where this is left out. */
  groups?: ReadonlyMap<string, NonNullable<Standing>>;
}

/** What one pass over all stocks gave. */
export interface Measured {
  stocks: ReadonlyMap<string, Stock>;
  snapshot: Snapshot;
  /** The P/E of the 500 largest companies together, losses and all. */
  marketMultiple: number | null;
}

/** The latest, which everything below reads unless it's given another. */
let latest: Measured = { stocks: new Map(), snapshot: { asOf: null, updated: null }, marketMultiple: null };
export const latestMeasured = () => latest;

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
function valueWithoutFigures(info: SymbolInfo, company: Company | undefined, price: number, day: string | undefined) {
  const shares = company || info.receipt ? null : yahooShares(info.symbol, day);
  return shares && { shares, marketValue: shares * price };
}

const estimates = (company: Company | undefined): Record<string, Value> => (company?.quarters.at(-1)?.epsEstimated ? { epsEstimated: true } : {});

/** The values by official earnings, where those shown are by adjusted ones and differ. */
function officialValues(shown: Company, values: Record<string, Value>, numbers: Partial<EpsNumbers> | undefined, today: number): Record<string, Value> {
  if (!hasAdjusted(shown)) return {};
  const { priceEarnings, epsGrowth } = numbers ?? {}, official = officialOnly(shown);
  const all = { ...growthValues(official.quarters, official.years, today), ...(priceEarnings !== undefined && { priceEarnings }), ...(epsGrowth !== undefined && { epsGrowth }) };
  return Object.fromEntries(Object.entries(all).flatMap(([key, value]) => (value === values[key] ? [] : [[officialKey(key), value]])));
}

/** The P/E beside that of the largest companies together. */
function againstMarket(values: Record<string, Value>, multiple: number | null): Record<string, Value> {
  const times = (pe: Value | undefined) => (typeof pe === "number" && multiple ? pe / multiple : null), official = values[officialKey("priceEarnings")];
  return { peVsMarket: times(values.priceEarnings), ...(official !== undefined && { [officialKey("peVsMarket")]: times(official) }) };
}

/** What every stock is measured with. */
interface Common {
  /** The past day that is measured; not there for the latest. */
  day?: string;
  /** The same as a time, or now: figures go out of date. */
  today: number;
  index: readonly Bar[];
  closes: ReadonlyMap<string, number>;
  packed: ReturnType<typeof packer>;
  adjusted: ReadonlyMap<string, AdjustedEps>;
}

function commonFrom(index: readonly Bar[], adjusted: Common["adjusted"], day?: string): Common {
  return {
    adjusted,
    day,
    today: day ? Date.parse(day) : Date.now(),
    index,
    closes: new Map(index.map((b) => [b.time, b.close])),
    packed: packer(day ? (symbol) => latest.stocks.get(symbol)?.series : undefined),
  };
}

function measure(info: SymbolInfo, bars: Bar[], company: Company | undefined, { announced, ...extras }: Extras, { index, closes, packed, adjusted, day, today }: Common): Stock {
  const series = packed(info.symbol, bars);
  const base = PATTERNS ? currentBase(findBases(bars), bars) : undefined;
  const price = bars.at(-1)!.close, quarters = company?.quarters ?? [], results = latestResults(quarters, announced);
  const values: Record<string, Value> = {
    ...priceValues(series, closes),
    pressure: volumePressure(bars.filter((b) => !b.partial))?.grade ?? null,
    ...(PATTERNS ? { toPivot: base ? percentChange(base.pivot, price) : null } : {}),
    firstTrade: extras.firstTradeDate,
    exchange: info.exchange,
    description: company?.industry || null,
    ...estimates(company),
    ...resultsValues(results, series),
    expected: expectedResults(quarters, results, new Date(today).toISOString().slice(0, 10)),
    ...valueWithoutFigures(info, company, price, day),
  };
  const stock: Stock = { symbol: info.symbol, name: info.name, series, values, earned: null, unsteady: null };
  if (!company) return stock;
  const history: History = { symbol: info.symbol, bars, splits: [], fetchedAt: "", ...extras };
  const shown = withAdjusted(company, adjusted.get(info.symbol), day);
  const n = companyNumbers(shown, history, index, info.receipt ?? false, today);
  Object.assign(values, growthValues(shown.quarters, shown.years, today), {
    marketValue: n.marketValue, shares: n.shares, priceEarnings: n.priceEarnings, priceSales: n.priceSales,
    epsGrowth: n.epsGrowth, salesGrowth: n.salesGrowth, netMargin: n.netMargin, operatingMargin: n.operatingMargin,
    grossMargin: n.grossMargin, returnOnEquity: n.returnOnEquity, debtToEquity: n.debtToEquity, beta: n.beta,
    dividendYield: n.dividendYield,
  });
  Object.assign(values, officialValues(shown, values, n.official, today));
  // How steady earnings are is told from more quarters than are ever all adjusted.
  return { ...stock, earned: yearsEarnings(shown, n.shares, today), unsteady: unsteadiness(company.quarters) };
}

/** The latest four quarters' earnings in dollars; null when one is missing or they're old. */
function yearsEarnings({ quarters }: Company, shares: number | null, today: number): number | null {
  const four = alike(quarters.slice(-4));
  const recent = four.length === 4 && today - Date.parse(four[3]!.end) <= 200 * 86_400_000;
  if (!recent || !shares || four.some((q) => q.eps === null)) return null;
  return shares * four.reduce((sum, q) => sum + q.eps!, 0);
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

/**
 * Every stock's measures, from the bars of each: `result` gives them, and `finish` puts them in place of
 * the latest. For a past `day` the bars, companies and index have to be those of then; the rest is seen to here.
 */
export function measuresBuilder(symbols: readonly SymbolInfo[], companies: ReadonlyMap<string, Company>, index: readonly Bar[], day?: string) {
  const infos = new Map(symbols.map((s) => [s.symbol, s]));
  const extras = storedExtras();
  const announced = announcedDays();
  const common = commonFrom(index, allAdjustedShown(), day);
  const next = new Map<string, Stock>();
  let asOf: string | null = null;

  function add(symbol: string, bars: Bar[]) {
    if (!bars.length) return;
    const own: Extras = { firstTradeDate: null, ...extras.get(symbol), announced: announced.get(symbol) };
    if (day) {
      own.dividends = own.dividends?.filter((d) => d.date <= day);
      own.announced = announcedBy(own.announced, day);
    }
    next.set(symbol, measure(infos.get(symbol)!, bars, companies.get(symbol), own, common));
    const last = bars.at(-1)!.time;
    if (!asOf || last > asOf) asOf = last;
  }

  function result(): Measured {
    // Which quarter's were known on a past day isn't stored.
    const funds: ReturnType<typeof fundCounts> = day ? new Map() : fundCounts();
    const steadiness = rankMetrics([...next.values()].map((s) => ({ symbol: s.symbol, steady: s.unsteady === null ? null : -s.unsteady })), ["steady"]);
    const multiple = multipleOf([...next.values()], listingShares([...next.keys()].flatMap((s) => companies.get(s) ?? [])));
    for (const stock of next.values()) {
      Object.assign(stock.values, againstMarket(stock.values, multiple), {
        steadiness: steadiness.get(stock.symbol)!.steady,
        funds: funds.get(stock.symbol)?.funds ?? null,
        fundsChange: funds.get(stock.symbol)?.change ?? null,
      });
    }
    return { stocks: next, snapshot: { asOf, updated: new Date().toISOString() }, marketMultiple: multiple };
  }

  return { add, result, finish: () => { latest = result(); } };
}

export async function buildMeasures(symbols: SymbolInfo[], index: Bar[]): Promise<void> {
  const names = symbols.map((s) => s.symbol);
  const builder = measuresBuilder(symbols, new Map([...allCompanies(names)].map((c) => [c.symbol, c])), index);
  await readPrices(names, [builder]);
  builder.finish();
}

/** The stock's industry group; `rating` stands in for a group that isn't ranked. */
function groupValues(standing: Standing, rating: number | null): Record<string, Value> {
  const group = standing?.group;
  if (!group) {
    return {
      industryRating: rating, groupName: standing?.name ?? null,
      groupRank: null, groupCount: null, groupRankGain: null, groupReturn: null, groupStocks: null,
    };
  }
  return {
    industryRating: groupRating(group.rank, group.of),
    groupName: standing.name,
    groupRank: group.rank,
    groupCount: group.of,
    groupRankGain: standing.rankBefore === null ? null : standing.rankBefore - group.rank,
    groupReturn: 100 * group.score,
    groupStocks: group.members.length,
  };
}

function strengthValues(strength: Rating | undefined): Record<string, Value> {
  return { strength12: strength?.months12 ?? null, strength6: strength?.months6 ?? null, strength3: strength?.months3 ?? null };
}

/** What is ranked against other stocks, and can change between builds. */
function ranked({ grades, prices, groups = standings() }: Ranks) {
  const combined = grades?.strength;
  return (symbol: string): Record<string, Value> => {
    return {
      combined: combined?.combined[symbol] ?? null,
      earnings: grades?.ranks[symbol]?.earnings ?? null,
      ...strengthValues(prices?.ratings[symbol]),
      business: grades?.ranks[symbol]?.business ?? null,
      ...groupValues(groups.get(symbol), combined?.industry[symbol] ?? null),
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

const pick = ({ values }: Stock, value: (key: string) => Value, keys: string[]): Record<string, Value> => ({
  ...Object.fromEntries(keys.map((k) => [k, value(k)])), ...(values.epsEstimated && { epsEstimated: true }),
  ...Object.fromEntries(keys.map(officialKey).flatMap((k) => (values[k] === undefined ? [] : [[k, values[k]]]))),
});

export function screenStocks(input: unknown, ranks: Ranks, { stocks, snapshot } = latest): ScreenResult {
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

/**
 * Values for some stocks; those without stored prices are left out. So is a figure of a company not
 * read yet, where null would say that there is none.
 */
export function values(input: unknown, ranks: Ranks, { stocks, snapshot } = latest): TableValues {
  const { symbols, ids } = (input ?? {}) as { symbols?: unknown; ids?: unknown };
  if (!Array.isArray(symbols) || symbols.length > 10_000) throw new HttpError(400, "Choose symbols");
  const keys = checked(ids);
  const read = reader(ranks);
  const rows = symbols.flatMap((symbol) => {
    const stock = stocks.get(String(symbol));
    if (!stock) return [];
    const have = keys.filter((k) => !COMPANY_ONLY.has(k) || k in stock.values);
    return [{ symbol: stock.symbol, name: stock.name, values: pick(stock, read(stock), have),
      priceDay: stock.series.time.at(-1)!, partial: stock.series.partial,
      before: daysBefore(stock.series, fullDay(stock.series)) }];
  });
  return { ...snapshot, rows };
}

/**
 * Every measure of one stock, from the prices its chart shows, so that the two agree. What needs all
 * stocks to compare with comes from the latest pass.
 */
export async function stockValues(symbol: string, ranks: Ranks,
  load: () => Promise<{ info: SymbolInfo; history: History; company: Company | null; index: Bar[] }>): Promise<StockValues> {
  // Without the source, what was stored will do.
  const own = await load().catch((error: unknown) => {
    if (!latest.stocks.has(symbol)) throw error;
    return null;
  });
  const { stocks, snapshot, marketMultiple } = latest;
  const built = stocks.get(symbol);
  const fresh = own ? remeasured(own) : built!;

  function remeasured({ info, history, company, index }: NonNullable<typeof own>) {
    const extras = { ...history, announced: announcedDays(symbol).get(symbol) };
    const adjusted = adjustedShown(symbol);
    const stock = measure(info, history.bars, company ?? undefined, extras, commonFrom(index, new Map(adjusted && [[symbol, adjusted]])));
    Object.assign(stock.values, againstMarket(stock.values, marketMultiple), {
      steadiness: built?.values.steadiness ?? null,
      funds: built?.values.funds ?? null,
      fundsChange: built?.values.fundsChange ?? null,
    });
    return stock;
  }

  return everyValue(fresh, snapshot, ranks);
}

const everyValue = (stock: Stock, snapshot: Snapshot, ranks: Ranks): StockValues => ({
  ...snapshot, asOf: stock.series.time.at(-1) ?? null, symbol: stock.symbol, name: stock.name,
  values: pick(stock, reader(ranks)(stock), MEASURES.map((m) => m.id)),
});

/** The same on a past day, where the stored prices are all there is. Null for a stock without any by then. */
export function pastValues(symbol: string, ranks: Ranks, { stocks, snapshot }: Measured): StockValues | null {
  const stock = stocks.get(symbol);
  return stock ? everyValue(stock, snapshot, ranks) : null;
}
