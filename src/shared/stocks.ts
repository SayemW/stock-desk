// Screens, the table's values and the reports that pick stocks by them, over all stocks at once. They
// run on the server from its memory, and in the browser from a ready-made table.
import type { Table } from "./files.ts";
import type { Before } from "./full-day.ts";
import { lossKey, officialKey, shownKey, yearKey, type Rule, type ScreenResult, type Snapshot, type TableValues, type Value } from "./measure-types.ts";
import { IN, isOnItsWay, MAX_RULES, meets, overPeriod, parseKey, ruleKey, validRule, type Dated } from "./measures.ts";
import { MIN_PRICE, MIN_VOLUME, TOP } from "./reports.ts";
import { isComing, justOut } from "./results.ts";
import { TREND_REPORTS, type TrendReport } from "./trend-reports.ts";
import type { Report, Row } from "./types.ts";

export interface Stocks extends Snapshot {
  symbols: readonly string[];
  names: readonly string[];
  /**
   * A measure by "id" or "id:n:unit", or what is known beside them: "priceDay", "partial",
   * "closesOnly" and "epsEstimated"; under `officialKey` the official value, where the one shown is by adjusted earnings. Under `lossKey` true, where a change is from a loss, and under `yearKey`, where a figure is of the last fiscal year. Undefined where it isn't known yet, while null says that there is none.
   */
  value(i: number, key: string): Value | undefined;
  /** What today's whole-day figures are worked out from, once the day is over. */
  before(i: number): Before | null;
}

/** Quarterly changes: missing for a company that hasn't been read yet, where null would say that it has none. */
export const COMPANY_ONLY: ReadonlySet<string> = new Set(["epsChange0", "salesChange0"]);

/** A table's columns for `Stocks.before`, which only whoever makes the table and `fromTable` need to know. */
export const BEFORE: Readonly<Record<string, (before: Before) => Value>> = {
  beforeDay: (b) => b.day, beforeClose: (b) => b.close, beforeRanges: (b) => b.ranges, beforeAverage: (b) => b.fifty?.average ?? null,
  beforeVolume: (b) => b.fifty?.volume ?? null, beforeDollars: (b) => b.fifty?.dollars ?? null, beforeUp: (b) => b.fifty?.up ?? null, beforeDown: (b) => b.fifty?.down ?? null,
};

function beforeIn(columns: Table["columns"], i: number): Before | null {
  const of = <T extends Value>(key: string) => (columns[key]?.[i] ?? null) as T | null;
  const day = of<string>("beforeDay"), average = of<number>("beforeAverage"), volume = of<number>("beforeVolume");
  if (day === null) return null;
  const fifty = average === null || volume === null ? null : { average, volume, dollars: of<number>("beforeDollars")!, up: of<number>("beforeUp")!, down: of<number>("beforeDown")! };
  return { day, close: of<number>("beforeClose")!, fifty, ranges: of<number>("beforeRanges") };
}

/** The closes of a stock, for a period that the table has no column for. */
export type Closes = (symbol: string) => Dated | null;

/** The same measure's other name: a period that is the usual one may be named or left out. */
export function otherName(key: string): string | null {
  const { measure: { id, period }, n, unit } = parseKey(key) ?? { measure: {} };
  if (!period || n !== period.n || unit !== period.unit) return null;
  return key === id ? `${id}:${n}:${unit}` : id!;
}

export function fromTable({ asOf, updated, symbols, names, columns }: Table, closes: Closes = () => null): Stocks {
  const found = new Map<string, readonly Value[] | null>();
  function column(key: string) {
    if (!found.has(key)) found.set(key, [key, otherName(key)].flatMap((name) => (name !== null && Object.hasOwn(columns, name) ? [columns[name]!] : []))[0] ?? null);
    return found.get(key)!;
  }
  function overOwnPeriod(symbol: string, key: string) {
    const asked = parseKey(key), own = asked?.measure.period && closes(symbol);
    return own ? overPeriod(own, asked!.measure.id, asked!.n, asked!.unit) : undefined;
  }
  /** Tables from before this was named have the year's margin for every company. */
  const isOfYear = (i: number, own: readonly Value[] | null) => (own ? own[i] === true : (column("netMargin")?.[i] ?? null) !== null);
  function value(i: number, key: string) {
    const own = column(key), shown = shownKey(key);
    if (key.startsWith(lossKey(""))) return own?.[i] || undefined;
    if (key === yearKey("netMargin")) return isOfYear(i, own) || undefined;
    if (!own) return overOwnPeriod(symbols[i]!, key);
    const unread = own[i] === null && COMPANY_ONLY.has(key) && columns.companyRead?.[i] === false;
    // A table has the shown value itself where it isn't by adjusted earnings.
    return unread || (shown !== key && own[i] === column(shown)?.[i]) ? undefined : own[i];
  }
  return { asOf, updated, symbols, names, value, before: (i) => beforeIn(columns, i) };
}

const areKeys = (keys: unknown): keys is string[] =>
  Array.isArray(keys) && keys.length <= 200 && keys.every((k) => typeof k === "string" && parseKey(k));

/** These of a stock's values, and what the page has to know of them: that they are estimates, from a loss, of a year, or the official ones. */
export function pick(stocks: Stocks, i: number, keys: readonly string[]): Record<string, Value> {
  const values: Record<string, Value> = Object.fromEntries(keys.map((k) => [k, stocks.value(i, k) ?? null]));
  if (stocks.value(i, "epsEstimated")) values.epsEstimated = true;
  for (const key of keys.flatMap((k) => [officialKey(k), lossKey(k), yearKey(k)])) {
    const more = stocks.value(i, key);
    if (more !== undefined) values[key] = more;
  }
  return values;
}

/** The places of the stocks that traded on the latest day. Only those can be compared. */
const current = (stocks: Stocks) => stocks.symbols.flatMap((_, i) => (stocks.asOf !== null && stocks.value(i, "priceDay") === stocks.asOf ? [i] : []));

export interface Asked {
  rules: readonly Rule[];
  columns: readonly string[];
  /** The symbols in each list, report or screen that a rule names. */
  sets?: Readonly<Record<string, readonly string[]>>;
}

const isSet = (set: unknown): set is string[] => Array.isArray(set) && set.length <= 10_000 && set.every((s) => typeof s === "string");

/** What a screen asks for, or in words what is wrong with it. */
export function readScreen(input: unknown): Asked | string {
  const { rules, columns = [], sets = {} } = (input ?? {}) as { rules?: unknown; columns?: unknown; sets?: unknown };
  if (!Array.isArray(rules) || rules.length > MAX_RULES || !rules.every(validRule)) return "Invalid screen rules";
  const given = (rule: Rule) => rule.measure !== IN || (Object.hasOwn(sets as object, rule.of!) && isSet((sets as Record<string, unknown>)[rule.of!]));
  if (!sets || typeof sets !== "object" || !rules.every(given)) return "A rule names stocks that weren't sent along";
  return areKeys(columns) ? { rules, columns, sets: sets as Record<string, string[]> } : "Unknown measure";
}

/** What a rule compares, for each stock. */
function valueOf(stocks: Stocks, rule: Rule, sets: NonNullable<Asked["sets"]>): (i: number) => Value {
  if (rule.measure === IN) {
    const set = new Set(sets[rule.of!]);
    return (i) => set.has(stocks.symbols[i]!);
  }
  const key = ruleKey(rule);
  return (i) => stocks.value(i, key) ?? null;
}

export function screen(stocks: Stocks, { rules, columns, sets = {} }: Asked): ScreenResult {
  const keys = [...new Set([...columns, ...rules.filter((rule) => rule.measure !== IN).map(ruleKey)])];
  const all = current(stocks), known: number[] = [], waiting: number[] = [], closesOnly = all.filter((i) => stocks.value(i, "closesOnly") === true);
  let left = all;
  const after = rules.map((rule) => {
    const value = valueOf(stocks, rule, sets);
    known.push(all.filter((i) => value(i) !== null).length);
    const about = parseKey(rule.measure)?.measure;
    waiting.push(about ? closesOnly.filter((i) => value(i) === null && isOnItsWay(about, stocks.value(i, "marketValue"))).length : 0);
    left = left.filter((i) => meets(rule, value(i)));
    return left.length;
  });
  const rows = left.map((i) => ({ symbol: stocks.symbols[i]!, name: stocks.names[i]!, values: pick(stocks, i, keys) }));
  return { asOf: stocks.asOf, updated: stocks.updated, total: all.length, after, known, rows, ...(closesOnly.length && { waiting }) };
}

/** Which values of which stocks are asked for, or in words what is wrong with that. */
export function readAsked(input: unknown): { symbols: string[]; ids: string[] } | string {
  const { symbols, ids } = (input ?? {}) as { symbols?: unknown; ids?: unknown };
  if (!Array.isArray(symbols) || symbols.length > 10_000) return "Choose symbols";
  return areKeys(ids) ? { symbols: symbols.map(String), ids } : "Unknown measure";
}

/** Values for some stocks. Left out are stocks without stored prices, and figures that aren't known yet. */
export function values(stocks: Stocks, { symbols, ids }: { symbols: readonly string[]; ids: readonly string[] }): TableValues {
  const places = new Map(stocks.symbols.map((symbol, i) => [symbol, i]));
  const rows = symbols.flatMap((symbol) => {
    const i = places.get(symbol);
    if (i === undefined) return [];
    const known = ids.filter((id) => stocks.value(i, id) !== undefined);
    return [{ symbol, name: stocks.names[i]!, values: pick(stocks, i, known),
      priceDay: String(stocks.value(i, "priceDay")), partial: stocks.value(i, "partial") === true, before: stocks.before(i), ...(stocks.value(i, "closesOnly") === true && { closesOnly: true as const }) }];
  });
  return { asOf: stocks.asOf, updated: stocks.updated, rows };
}

/** How earnings and sales grew in the latest quarter, for a row. */
export function growthIn(value: (key: string) => Value | undefined): Pick<Row, "epsChange" | "epsFromLoss" | "salesChange" | "epsOfficial"> {
  const number = (found: Value | undefined) => (typeof found === "number" ? found : null), official = value(officialKey("epsChange0"));
  return {
    epsChange: number(value("epsChange0")), salesChange: number(value("salesChange0")),
    ...(value(lossKey("epsChange0")) && { epsFromLoss: true as const }), ...(official !== undefined && { epsOfficial: number(official) }),
  };
}

type Picked = Pick<Report, "asOf" | "covered" | "rows">;

const numberIn = (stocks: Stocks) => (i: number, key: string) => {
  const value = stocks.value(i, key);
  return typeof value === "number" ? value : null;
};

/** A stock as a list or a report shows it. */
export function rowOf(stocks: Stocks, i: number): Row {
  const number = numberIn(stocks);
  return {
    symbol: stocks.symbols[i]!, name: stocks.names[i]!, price: number(i, "price")!, change: number(i, "change"),
    volumeVsAverage: number(i, "volumeVsAverage"), offHigh: number(i, "offHigh"), yearChange: number(i, "changeOver:12:m"),
    ...growthIn((key) => stocks.value(i, key)),
    ...(stocks.value(i, "epsEstimated") ? { epsEstimated: true } : {}),
  };
}

/** The stocks with a price of the latest session that trade enough for a report; `covered` counts the others too. */
function traded(stocks: Stocks) {
  const all = current(stocks), number = numberIn(stocks);
  const text = (i: number, key: string) => (stocks.value(i, key) ?? null) as string | null;
  const row = (i: number) => rowOf(stocks, i);
  const enough = all.filter((i) => (number(i, "price") ?? 0) >= MIN_PRICE && (number(i, "avgVolume") ?? 0) >= MIN_VOLUME);
  const byName = (a: number, b: number) => stocks.symbols[a]!.localeCompare(stocks.symbols[b]!);
  return { all, covered: all.length, enough, number, text, row, byName };
}

/** Stocks whose results came out in the days up to the latest session, newest first, then the largest rise. */
export function justReported(stocks: Stocks): Picked {
  const { covered, enough, number, text, row, byName } = traded(stocks), { asOf } = stocks;
  const day = (i: number) => text(i, "reported"), since = (i: number) => number(i, "sinceResults") ?? -Infinity;
  const found = enough.filter((i) => day(i) && justOut(day(i)!, asOf!));
  found.sort((a, b) => day(b)!.localeCompare(day(a)!) || since(b) - since(a) || byName(a, b));
  // Until the new figures are in, the stored growth is an older quarter's.
  const rows = found.map((i) => (stocks.value(i, "resultsFiled") ? row(i) : { ...row(i), epsChange: null, epsFromLoss: undefined, salesChange: null, epsOfficial: undefined, awaiting: true }));
  return { asOf, covered, rows };
}

/** Stocks whose next results should come within two weeks, going by last year's day; soonest first, then the largest company. */
export function resultsExpected(stocks: Stocks): Picked {
  const { covered, enough, number, text, row, byName } = traded(stocks), { asOf } = stocks;
  const day = (i: number) => text(i, "expected"), size = (i: number) => number(i, "marketValue") ?? 0;
  const found = enough.filter((i) => day(i) && isComing(day(i)!, asOf!));
  found.sort((a, b) => day(a)!.localeCompare(day(b)!) || size(b) - size(a) || byName(a, b));
  return { asOf, covered, rows: found.map(row) };
}

/** Stocks high in the combined rating, and in strength and earnings by themselves; the best first. */
export function topRated(stocks: Stocks): Picked {
  const { covered, enough, number, row, byName } = traded(stocks);
  const rating = (key: string) => (i: number) => number(i, key) ?? 0;
  const combined = rating("combined"), strength = rating("strength12"), earnings = rating("earnings");
  const found = enough.filter((i) => combined(i) >= TOP.combined && strength(i) >= TOP.parts && earnings(i) >= TOP.parts);
  found.sort((a, b) => combined(b) - combined(a) || strength(b) - strength(a) || byName(a, b));
  return { asOf: stocks.asOf, covered, rows: found.map(row) };
}

/** The stocks of a report that no table answers, in its order. */
export function listedReport(stocks: Stocks, symbols: readonly string[]): Picked {
  const places = new Map(stocks.symbols.map((symbol, i) => [symbol, i]));
  return { asOf: stocks.asOf, covered: current(stocks).length, rows: symbols.flatMap((symbol) => {
    const i = places.get(symbol);
    return i === undefined ? [] : [rowOf(stocks, i)];
  }) };
}

/** The stocks that meet all rules of a trend report, the strongest first. It has limits of its own for price and volume. */
export function trendReport(stocks: Stocks, name: TrendReport): Picked {
  const { all, covered, number, row, byName } = traded(stocks), { rules } = TREND_REPORTS[name];
  const strength = (i: number) => number(i, "strength12") ?? 0;
  const found = all.filter((i) => rules.every((rule) => meets(rule, stocks.value(i, ruleKey(rule)) ?? null)));
  found.sort((a, b) => strength(b) - strength(a) || byName(a, b));
  return { asOf: stocks.asOf, covered, rows: found.map(row) };
}
