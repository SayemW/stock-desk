// Every stock's measures, kept in memory so that a screen over all of them takes a moment.
import { covers, storedExtras, type BulkStatus } from "./bulk.ts";
import { allCompanies, announcedDays } from "./companies.ts";
import { db } from "./db.ts";
import { standings } from "./groups.ts";
import { HttpError } from "./fetch.ts";
import { readPrices } from "./pass.ts";
import { packer } from "./series.ts";
import { adjustedShown, allAdjustedShown } from "./shown.ts";
import { yahooShares } from "./share-counts.ts";
import { announcedBy } from "../shared/as-of.ts";
import { currentBase, findBases } from "../shared/bases.ts";
import { PATTERNS } from "../shared/patterns.ts";
import { listingShares } from "../shared/groups.ts";
import { companyNumbers, type EpsNumbers } from "../shared/company-numbers.ts";
import type { Grades } from "../shared/combined.ts";
import { daysBefore } from "../shared/full-day.ts";
import { fromRange, type YearRange } from "../shared/closes.ts";
import { fullDay, growthValues, isOnItsWay, MEASURES, overPeriod, parseKey, priceValues, unsteadiness, type Series } from "../shared/measures.ts";
import type { Standing } from "../shared/published-groups.ts";
import { rankMetrics } from "../shared/ratings.ts";
import type { Rating, RatingReport } from "../shared/strength.ts";
import { expectedResults, latestResults, resultsValues } from "../shared/results.ts";
import { percentChange } from "../shared/series.ts";
import { alike, hasAdjusted, officialOnly, withAdjusted } from "../shared/shown-eps.ts";
import { COMPANY_ONLY, pick, readAsked, readScreen, screen, values as valuesOf, type Stocks } from "../shared/stocks.ts";
import { lossKey, officialKey, type ScreenResult, type Snapshot, type TableValues, type StockValues, type Value } from "../shared/measure-types.ts";
import type { AdjustedEps, Bar, Company, History, SymbolInfo } from "../shared/types.ts";

/** By the earnings that are shown, and by the official ones. */
type Twice<T> = Record<"shown" | "official", T>;
type Earned = Twice<number | null>;
const NOTHING: Earned = { shown: null, official: null };

interface Stock {
  symbol: string;
  name: string;
  series: Series;
  values: Record<string, Value>;
  /** Trailing four quarters' earnings in dollars, for the market's multiple. */
  earned: Earned;
  /** During the first download: only its closes are there yet, so all that needs highs, lows, volume or dividends is null. */
  closesOnly?: true;
}

/** The ratings as they stand, which are ranked elsewhere. */
export interface Ranks {
  grades: Grades | null;
  prices: RatingReport;
  /** Each stock's industry group; the current ones where this is left out. */
  groups?: ReadonlyMap<string, Standing>;
}

/** What one pass over all stocks gave. */
export interface Measured {
  stocks: ReadonlyMap<string, Stock>;
  snapshot: Snapshot;
  /** The P/E of the 500 largest companies together, losses and all. */
  marketMultiple: Twice<number | null>;
  /** How steady each company's earnings are, ranked among all of them. */
  steadiness: ReadonlyMap<string, number | null>;
}

/** Whether nearly all stocks' prices, and all companies' figures, are there: what ranks or sums them up is left empty without. */
export interface Whole { prices: boolean; companies: boolean }

/** The latest, which everything below reads unless it's given another. */
let latest: Measured = { stocks: new Map(), snapshot: { asOf: null, updated: null }, marketMultiple: NOTHING, steadiness: new Map() };

/** How many of the largest companies stand for the market. */
const LARGEST = 500;

function fundCounts() {
  const result = new Map<string, { funds: number; change: number | null }>();
  // None before the published counts have come.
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
type Extras = Pick<History, "firstTradeDate" | "dividends" | "eventsUntil"> & { announced?: string | null };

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
  return Object.fromEntries(Object.entries(all).flatMap(([key, value]) => (value === values[key] || key.startsWith(lossKey("")) ? [] : [[officialKey(key), value]])));
}

/** The P/E beside that of the largest companies together. */
function againstMarket(values: Record<string, Value>, multiple: Measured["marketMultiple"]): Record<string, Value> {
  const times = (pe: Value | undefined, by: number | null) => (typeof pe === "number" && by ? pe / by : null), official = values[officialKey("priceEarnings")];
  return { peVsMarket: times(values.priceEarnings, multiple.shown), ...(official !== undefined && { [officialKey("peVsMarket")]: times(official, multiple.official) }) };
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
    ...(PATTERNS ? { toPivot: base ? percentChange(base.pivot, price) : null } : {}),
    firstTrade: extras.firstTradeDate,
    exchange: info.exchange,
    description: company?.industry || null,
    ...estimates(company),
    ...resultsValues(results, series),
    expected: expectedResults(quarters, results, new Date(today).toISOString().slice(0, 10)),
    ...valueWithoutFigures(info, company, price, day),
  };
  const stock: Stock = { symbol: info.symbol, name: info.name, series, values, earned: NOTHING };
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
  return { ...stock, earned: { shown: yearsEarnings(shown, n.shares, today), official: yearsEarnings(company, n.shares, today) } };
}

/** What rests on the number of shares, or on both the price and the earnings of one. */
const ON_SHARES = ["shares", "marketValue", "priceEarnings", "priceSales"];

const blank = ({ time }: Bar): Bar => ({ time, open: NaN, high: NaN, low: NaN, close: NaN, volume: NaN });

/** A stock without a price that can stand beside the others': what rests on one is still on its way. */
function withoutPrices(stock: Stock): Stock {
  const values = { ...stock.values, ...Object.fromEntries(MEASURES.filter((m) => isOnItsWay(m, null)).map((m) => [m.id, null])) };
  delete values[officialKey("priceEarnings")];
  return { ...stock, closesOnly: true, values };
}

/** What came from a price or volume that isn't known is NaN, and null from here on. */
const known = (value: Value): Value => (Number.isNaN(value) ? null : value);
const allKnown = (values: Stock["values"]): Stock["values"] => Object.fromEntries(Object.entries(values).map(([key, value]) => [key, known(value)]));
/** A stock measured by its closes alone. They begin some days later than what beta goes by, so it would come out a little different. */
function ofCloses(stock: Stock, range: Stock["values"]): Stock {
  const values: Stock["values"] = { ...allKnown(stock.values), beta: null, ...range, ...Object.fromEntries(ON_SHARES.map((key) => [key, null])) };
  delete values[officialKey("priceEarnings")];
  return { ...stock, closesOnly: true, values };
}

/** The latest four quarters' earnings in dollars; null when one is missing, they're old or in another currency. */
function yearsEarnings({ quarters, currency }: Company, shares: number | null, today: number): number | null {
  const four = alike(quarters.slice(-4));
  const recent = four.length === 4 && today - Date.parse(four[3]!.end) <= 200 * 86_400_000;
  if (!recent || !shares || currency || four.some((q) => q.eps === null)) return null;
  return shares * four.reduce((sum, q) => sum + q.eps!, 0);
}

/** What the largest companies are valued at over what they earned, each company counted once. */
function multipleOf(all: Stock[], part: ReadonlyMap<string, number>, by: keyof Earned): number | null {
  const value = (s: Stock) => s.values.marketValue as number;
  const largest = all
    // A price under one year's earnings is a slip in the filed figures, not a bargain.
    .filter((s) => s.earned[by] !== null && typeof s.values.marketValue === "number" && !(value(s) < s.earned[by]))
    .sort((a, b) => value(b) - value(a))
    .slice(0, LARGEST);
  const sum = (of: (s: Stock) => number) => largest.reduce((total, s) => total + of(s) * (part.get(s.symbol) ?? 1), 0);
  const earned = sum((s) => s.earned[by]!);
  return largest.length === LARGEST && earned > 0 ? sum(value) / earned : null;
}

/**
 * How steady each company's earnings are, 99 for the steadiest. It needs no prices, so it's right from the start of a
 * first download on. By the official earnings: it takes more quarters than are ever all adjusted.
 */
function steadinessOf(companies: Iterable<Company>): Measured["steadiness"] {
  const found = [...companies].map(({ symbol, quarters }) => ({ symbol, strays: unsteadiness(quarters) }));
  const ranked = rankMetrics(found.map(({ symbol, strays }) => ({ symbol, steady: strays === null ? null : -strays })), ["steady"]);
  return new Map([...ranked].map(([symbol, { steady }]) => [symbol, steady]));
}

/**
 * Every stock's measures, from the bars of each: `result` gives them, and `finish` puts them in place of
 * the latest. For a past `day` the bars, companies and index have to be those of then; the rest is seen to here.
 */
export function measuresBuilder(symbols: readonly SymbolInfo[], companies: ReadonlyMap<string, Company>, index: readonly Bar[], day?: string, whole: Whole = { prices: true, companies: true }) {
  const infos = new Map(symbols.map((s) => [s.symbol, s]));
  const extras = storedExtras();
  const announced = announcedDays();
  const common = commonFrom(index, allAdjustedShown(), day);
  const next = new Map<string, Stock>(), old = new Map<string, Stock>();

  /** `range`: of some day only the close is known, and this is the year's range by the source. What else needs that day's is still on its way. */
  function add(symbol: string, bars: Bar[], range?: YearRange) {
    if (!bars.length) return;
    const own: Extras = { firstTradeDate: null, ...extras.get(symbol), announced: announced.get(symbol) };
    if (day) {
      own.dividends = own.dividends?.filter((d) => d.date <= day);
      own.announced = announcedBy(own.announced, day);
    }
    const stock = measure(infos.get(symbol)!, bars, companies.get(symbol), own, common);
    next.set(symbol, range ? { ...stock, closesOnly: true, values: { ...allKnown(stock.values), ...fromRange(range, bars) } } : stock);
  }

  /**
   * For a stock whose whole days weren't there when they were read; where they were, these change nothing: `bars` have only closes, and NaN for the rest and for closes that aren't known.
   * They don't tell of splits, and after one the price is on other shares than the figures: what rests on both waits.
   */
  function addCloses(symbol: string, bars: Bar[], firstTradeDate: string | null, range: YearRange = {}) {
    const info = infos.get(symbol);
    if (!info || next.has(symbol) || Number.isNaN(bars.at(-1)?.close ?? NaN)) return;
    next.set(symbol, ofCloses(measure(info, bars, companies.get(symbol), { firstTradeDate, announced: announced.get(symbol) }, common), fromRange(range, bars)));
  }

  /**
   * For a stock whose days end too early to stand beside the others: until newer ones or its closes come it keeps its
   * place, and all that rests on a price waits.
   */
  function addOld(symbol: string, bars: Bar[]) {
    const info = infos.get(symbol);
    if (!info || !bars.length) return;
    old.set(symbol, withoutPrices(measure(info, bars.map(blank), companies.get(symbol), { firstTradeDate: null, ...extras.get(symbol), announced: announced.get(symbol) }, common)));
  }

  function result(): Measured {
    const asOf = [...next.values()].reduce<string | null>((day, { series }) => (day && day > series.time.at(-1)! ? day : series.time.at(-1)!), null);
    for (const [symbol, stock] of old) if (!next.has(symbol)) next.set(symbol, stock);
    // Which quarter's were known on a past day isn't stored.
    const funds: ReturnType<typeof fundCounts> = day ? new Map() : fundCounts();
    // On a past day, only those that were traded by then.
    const steadiness = whole.companies ? steadinessOf([...companies.values()].filter((c) => !day || next.has(c.symbol))) : new Map<string, number | null>();
    const all = [...next.values()], part = listingShares([...next.keys()].flatMap((s) => companies.get(s) ?? []));
    const multiple = whole.prices ? { shown: multipleOf(all, part, "shown"), official: multipleOf(all, part, "official") } : NOTHING;
    for (const stock of next.values()) {
      Object.assign(stock.values, againstMarket(stock.values, multiple), {
        steadiness: steadiness.get(stock.symbol) ?? null,
        funds: funds.get(stock.symbol)?.funds ?? null,
        fundsChange: funds.get(stock.symbol)?.change ?? null,
      });
    }
    return { stocks: next, snapshot: { asOf, updated: new Date().toISOString() }, marketMultiple: multiple, steadiness };
  }

  return { add, addCloses, addOld, result, finish: () => { latest = result(); } };
}

export async function buildMeasures(symbols: SymbolInfo[], index: Bar[]): Promise<void> {
  const names = symbols.map((s) => s.symbol);
  const builder = measuresBuilder(symbols, new Map([...allCompanies(names)].map((c) => [c.symbol, c])), index);
  await readPrices(names, [builder]);
  builder.finish();
}

/** The stock's industry group. */
function groupValues(standing: Standing | undefined): Record<string, Value> {
  const group = standing?.group;
  if (!group) {
    return {
      groupName: standing?.name ?? null,
      groupRank: null, groupCount: null, groupRankGain: null, groupReturn: null, groupStocks: null,
    };
  }
  return {
    groupName: standing.name,
    groupRank: group.rank,
    groupCount: group.of,
    groupRankGain: standing.rankBefore === null ? null : standing.rankBefore - group.rank,
    groupReturn: group.score === null ? null : 100 * group.score,
    groupStocks: group.stocks,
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
      ...groupValues(groups.get(symbol)),
    };
  };
}

/** The stocks as screens, the table and reports read them, wherever these run. */
export function stocksOf(ranks: Ranks, { stocks, snapshot }: Pick<Measured, "stocks" | "snapshot"> = latest): Stocks {
  const all = [...stocks.values()], join = ranked(ranks), joined: Record<string, Value>[] = [];
  const beside: Record<string, (stock: Stock) => Value> = {
    priceDay: (s) => s.series.time.at(-1)!, partial: (s) => s.series.partial, epsEstimated: (s) => s.values.epsEstimated ?? null,
    closesOnly: (s) => s.closesOnly ?? null,
  };
  function value(i: number, key: string): Value | undefined {
    const stock = all[i]!, asked = parseKey(key);
    if (!asked) return Object.hasOwn(beside, key) ? beside[key]!(stock) : stock.values[key];
    const { measure: { id, period }, n, unit } = asked;
    if (period) return known(overPeriod(stock.series, id, n, unit));
    const own = joined[i] ??= join(stock.symbol), found = id in own ? own[id] : stock.values[id];
    // Of a company not read yet, null would say that it has none.
    return found ?? (COMPANY_ONLY.has(id) && !(id in stock.values) ? undefined : null);
  }
  return { ...snapshot, symbols: all.map((s) => s.symbol), names: all.map((s) => s.name), value, before: (i) => daysBefore(all[i]!.series, fullDay(all[i]!.series)) };
}

function valid<T>(read: T | string): T {
  if (typeof read === "string") throw new HttpError(400, read);
  return read;
}

export const screenStocks = (input: unknown, ranks: Ranks, measured = latest): ScreenResult => screen(stocksOf(ranks, measured), valid(readScreen(input)));
/** Of how many stocks a screen should be, where many aren't measured yet: it mustn't pass for one of them all. */
export const missing = ({ expected, noData }: BulkStatus, measured = latest) =>
  (covers(measured.stocks.size + noData, expected) ? {} : { expected: expected - noData });

export const values = (input: unknown, ranks: Ranks, measured = latest): TableValues => valuesOf(stocksOf(ranks, measured), valid(readAsked(input)));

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
  const { stocks, snapshot, marketMultiple, steadiness } = latest;
  const built = stocks.get(symbol);
  const fresh = own ? remeasured(own) : built!;

  function remeasured({ info, history, company, index }: NonNullable<typeof own>) {
    const extras = { ...history, announced: announcedDays(symbol).get(symbol) };
    const adjusted = adjustedShown(symbol, history.splits);
    const stock = measure(info, history.bars, company ?? undefined, extras, commonFrom(index, new Map(adjusted && [[symbol, adjusted]])));
    Object.assign(stock.values, againstMarket(stock.values, marketMultiple), {
      steadiness: steadiness.get(symbol) ?? null,
      funds: built?.values.funds ?? null,
      fundsChange: built?.values.fundsChange ?? null,
    });
    return stock;
  }

  return everyValue(fresh, snapshot, ranks);
}

function everyValue(stock: Stock, snapshot: Snapshot, ranks: Ranks): StockValues {
  const own = stocksOf(ranks, { stocks: new Map([[stock.symbol, stock]]), snapshot });
  return {
    ...snapshot, asOf: stock.series.time.at(-1) ?? null, symbol: stock.symbol, name: stock.name,
    values: pick(own, 0, MEASURES.map((m) => m.id)),
  };
}

/** The same on a past day, where the stored prices are all there is. Null for a stock without any by then. */
export function pastValues(symbol: string, ranks: Ranks, { stocks, snapshot }: Measured): StockValues | null {
  const stock = stocks.get(symbol);
  return stock ? everyValue(stock, snapshot, ranks) : null;
}
