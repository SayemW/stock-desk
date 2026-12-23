// The list of measures, the arithmetic for those that come from prices, and how a rule is met.
import { PATTERN_MEASURE, PATTERNS } from "./patterns.ts";
import { unsteadinessOf } from "./formulas.ts";
import { NAMES } from "./names.ts";
import { lossKey, type GroupId, type Measure, type PeriodUnit, type Rule, type Value } from "./measure-types.ts";
import { monthsBefore, percentChange, sma } from "./series.ts";
import { daysBefore, fullDayValues } from "./full-day.ts";
import { settled } from "./periods.ts";
import type { Bar, Period } from "./types.ts";

/** Every letter a grade can be, best first: the order to sort and list them in. */
export const GRADES = ["A+", "A", "A-", "B+", "B", "B-", "C+", "C", "C-", "D+", "D", "D-", "E"];
const whole = { letters: GRADES.filter((g) => g.length === 1) };

type Extra = Pick<Measure, "unit" | "period" | "letters" | "needs">;
const make = (kind: Measure["kind"]) => (group: GroupId, id: string, name: string, short: string, extra: Extra = {}): Measure =>
  ({ id, group, name, short, kind, ...extra });
const number = make("number"), grade = make("grade"), flag = make("flag"), date = make("date"), text = make("text");
const percent = { unit: "%" } as const, dollars = { unit: "$" } as const, times = { unit: "x" } as const, shares = { unit: "shares" } as const;

const AGO = ["Latest quarter", "1 quarter ago", "2 quarters ago", "3 quarters ago"];
const quarters = (group: "earnings" | "sales", key: string, what: string) =>
  AGO.map((when, i) => number(group, `${key}Change${i}`, `${what} change, ${when.toLowerCase()}`, i ? `${what} ${i}Q ago` : `${what} chg`, percent));
const named = (id: keyof typeof NAMES): [string, string, string] => [id, NAMES[id].name, NAMES[id].short];

/** In the trend reports too. */
export const AVERAGE_RISING = "average200Rising";
const MOST_RISING = 8;

/** What closes alone don't give (dividends come with the full days), and what has to wait for all stocks' prices. */
const NEEDS: Record<string, Measure["needs"]> = {};
for (const id of ["offHigh", "aboveLow", PATTERN_MEASURE, "volume", "volumeVsAverage", "avgVolume", "dollarVolume", "upDownVolume", "closingRange", "range", "beta", "dividendYield"]) NEEDS[id] = "days";
for (const id of ["groupRank", "groupRankGain", "groupReturn", "groupStocks", "groupCount", "peVsMarket"]) NEEDS[id] = "all";
for (const id of ["marketValue", "shares", "priceEarnings", "priceSales"]) NEEDS[id] = "shares";

const ALL: Measure[] = [
  number("ratings", ...named("combined")),
  number("ratings", ...named("earnings")),
  number("ratings", ...named("strength12")),
  number("ratings", ...named("strength6")),
  number("ratings", ...named("strength3")),
  grade("ratings", ...named("business"), whole),
  number("ratings", ...named("steadiness")),

  ...quarters("earnings", "eps", "EPS"),
  flag("earnings", "epsSpeeding", "EPS growth speeding up", "EPS faster"),
  number("earnings", "epsGrowth", "EPS growth a year, 3 years", "EPS 3Y", percent),
  number("earnings", "yearEpsChange", "EPS change, last fiscal year", "EPS yr", percent),
  date("earnings", "reported", "Latest results announced", "Reported"),
  date("earnings", "expected", "Next results expected (an estimate from last year's day)", "Expected"),
  flag("earnings", "resultsFiled", "Figures of the latest results are in", "Figures in"),
  number("earnings", "sinceResults", "Price change since the close before the results", "Since results", percent),

  ...quarters("sales", "sales", "Sales"),
  flag("sales", "salesSpeeding", "Sales growth speeding up", "Sales faster"),
  number("sales", "salesGrowth", "Sales growth a year, 3 years", "Sales 3Y", percent),
  number("sales", "yearSalesChange", "Sales change, last fiscal year", "Sales yr", percent),

  number("industry", "groupRank", "Industry group rank (1 is strongest)", "Group rank"),
  number("industry", "groupRankGain", "Group ranks gained in 3 months", "Group up"),
  number("industry", "groupReturn", "Group return, 6 months", "Group 6M", percent),
  number("industry", "groupStocks", "Stocks in the group", "In group"),
  number("industry", "groupCount", "Groups ranked", "Groups"),
  text("industry", "groupName", "Industry group", "Group"),

  number("shares", "marketValue", "Market value", "Mkt value", dollars),
  number("shares", "shares", "Shares outstanding", "Shares", shares),
  number("shares", "funds", "Funds holding it (latest quarter imported)", "Funds"),
  number("shares", "fundsChange", "Change in funds holding it", "Funds chg", percent),

  number("price", "price", "Price", "Price", dollars),
  number("price", "change", "Change on the day", "Chg", percent),
  number("price", "changeOver", "Price change over a period", "Change", { ...percent, period: { units: ["d", "w", "m"], n: 4, unit: "w" } }),
  number("price", "vsAverage", "Price against its moving average", "Vs avg", { ...percent, period: { units: ["d", "w"], n: 50, unit: "d" } }),
  flag("price", "shortAverages", "Averages in order: 10 over 21 over 50 days", "10>21>50"),
  flag("price", "longAverages", "Averages in order: 50 over 150 over 200 days", "50>150>200"),
  number("price", AVERAGE_RISING, "200-day average rising, months in a row (up to 8)", "200d rising"),
  number("price", ...named("offHigh"), percent),
  number("price", "aboveLow", "Above the 52-week low", "Off low", percent),
  ...(PATTERNS ? [number("price", PATTERN_MEASURE, "Left to the buy point (below 0 is past it)", "To buy pt", percent)] : []),
  number("price", "lineOffHigh", "RS line from its 52-week high", "RS line off high", percent),
  flag("price", "lineHigh", "RS line at a 52-week high", "RS line high"),
  number("price", "volume", "Volume, last full day", "Volume", shares),
  number("price", "volumeVsAverage", `${NAMES.volumeVsAverage.name}, last full day`, NAMES.volumeVsAverage.short, percent),
  number("price", ...named("avgVolume"), shares),
  number("price", ...named("dollarVolume"), dollars),
  number("price", "upDownVolume", "Up volume over down volume, 50 days", "Up/down vol", times),
  number("price", "closingRange", "Close within the day's range (100 is the high)", "Close range", percent),
  number("price", ...named("range"), percent),
  number("price", "beta", "Beta against the S&P 500", "Beta"),

  number("margins", "netMargin", "After-tax margin, last fiscal year", "Net margin", percent),
  number("margins", "operatingMargin", "Operating margin, last fiscal year", "Op margin", percent),
  number("margins", "grossMargin", "Gross margin, last fiscal year", "Gross margin", percent),
  number("margins", "returnOnEquity", "Return on equity", "ROE", percent),
  number("margins", "debtToEquity", "Long-term debt to equity", "Debt/eq", times),
  number("margins", "priceEarnings", "Price to earnings", "P/E", times),
  number("margins", "peVsMarket", "P/E against the 500 largest companies'", "P/E vs mkt", times),
  number("margins", "priceSales", "Price to sales", "P/S", times),
  number("margins", "dividendYield", "Dividend yield", "Yield", percent),

  date("general", "firstTrade", "First day of trading", "First traded"),
  text("general", "exchange", "Exchange", "Exchange"),
  text("general", "description", "Business, as SEC classes it", "Business"),
];
export const MEASURES: Measure[] = ALL.map((m) => ({ ...m, needs: NEEDS[m.id] }));

/** Whether a stock with only its closes so far, and no value here, gets one with its full days. Without its share count nothing that rests on it can be told; with it, a dash is a dash, as for a P/E on a loss. */
export const isOnItsWay = ({ needs, group }: Pick<Measure, "needs" | "group">, marketValue: Value | undefined) =>
  (needs === "shares" ? marketValue == null : needs === "days" || (!needs && group === "price"));

const BY_ID = new Map(MEASURES.map((m) => [m.id, m]));
const LIMIT = { d: 500, w: 100, m: 24 };

/** A measure with its period, from "id" or "id:n:unit"; null for one that doesn't exist. */
export function parseKey(key: string): { measure: Measure; n: number; unit: PeriodUnit } | null {
  const [id, n, unit, ...rest] = key.split(":");
  const measure = BY_ID.get(id!);
  if (!measure || rest.length) return null;
  const period = measure.period;
  if (n === undefined) return { measure, n: period?.n ?? 0, unit: period?.unit ?? "d" };
  return period && period.units.includes(unit as PeriodUnit) && /^\d+$/.test(n) && +n >= 1 && +n <= LIMIT[unit as PeriodUnit]
    ? { measure, n: +n, unit: unit as PeriodUnit } : null;
}

/** What a rule goes by that asks whether a stock is in a list, a report or another screen. It's no measure, so no column has it. */
export const IN = "in";
const isSource = (of: unknown) => typeof of === "string" && /^(list|flags|report|screen):.{1,100}$/.test(of);

/** The string a rule's value goes under. */
export function ruleKey({ measure, n, unit, of }: Rule): string {
  if (measure === IN) return `${IN}:${of}`;
  return n === undefined && unit === undefined ? measure : `${measure}:${n}:${unit}`;
}

export const MAX_RULES = 40;

const isBound = (x: unknown) => x === undefined || Number.isFinite(x);
const isDay = (x: unknown) => x === undefined || (typeof x === "string" && /^\d{4}-\d\d-\d\d$/.test(x));

/** Whether a rule has the limits that its kind of measure goes by. */
const LIMITS: Record<Measure["kind"], (rule: Rule, measure: Measure) => boolean> = {
  number: ({ min, max }) => isBound(min) && isBound(max) && (min !== undefined || max !== undefined),
  grade: ({ grades }, { letters }) => Array.isArray(grades) && grades.length > 0 && grades.every((g) => letters!.includes(g)),
  flag: ({ is }) => typeof is === "boolean",
  date: ({ from, to }) => isDay(from) && isDay(to) && (from !== undefined || to !== undefined),
  text: () => false,
};

export function validRule(input: unknown): input is Rule {
  if (!input || typeof input !== "object") return false;
  const rule = input as Rule;
  if (rule.measure === IN) return isSource(rule.of) && typeof rule.is === "boolean";
  const found = typeof rule.measure === "string" && !rule.measure.includes(":") ? parseKey(ruleKey(rule)) : null;
  return found !== null && LIMITS[found.measure.kind](rule, found.measure);
}

export function meets(rule: Rule, value: Value): boolean {
  if (value === null) return false;
  if (typeof value === "boolean") return value === rule.is;
  if (typeof value === "number") return value >= (rule.min ?? -Infinity) && value <= (rule.max ?? Infinity);
  // An A in a rule takes in A+ and A-.
  if (rule.grades) return rule.grades.includes(value) || rule.grades.includes(value.charAt(0));
  return value >= (rule.from ?? "") && value <= (rule.to ?? "9999");
}

/** The daily bars a stock is measured from, packed so that every stock's fit in memory. NaN is a price or volume that isn't known. Never written to: a past day's may be a view of the latest ones. */
export interface Series {
  time: string[];
  close: Float64Array;
  high: Float64Array;
  low: Float64Array;
  volume: Float64Array;
  /** The last day is still trading. */
  partial: boolean;
}

/** As much of a series as a measure with a period needs. */
export interface Dated {
  time: readonly string[];
  close: ArrayLike<number>;
}

/** About two years, which is as far back as any period goes. */
export const KEPT = 510;

export function pack(bars: readonly Bar[]): Series {
  const kept = bars.slice(-KEPT);
  const column = (key: "close" | "high" | "low" | "volume") => Float64Array.from(kept, (b) => b[key]);
  return {
    time: kept.map((b) => b.time),
    close: column("close"), high: column("high"), low: column("low"), volume: column("volume"),
    partial: kept.at(-1)?.partial ?? false,
  };
}

/** The latest finished day; -1 without one. */
export const fullDay = (s: Series) => s.close.length - (s.partial ? 2 : 1);

const mean = (list: ArrayLike<number>, from: number, to: number) => {
  let sum = 0;
  for (let i = from; i < to; i++) sum += list[i]!;
  return sum / (to - from);
};

/** Sessions are counted by the days a stock traded on: with one that isn't known since `from`, the count may be off. */
function hasUnknown(close: ArrayLike<number>, from: number): boolean {
  for (let i = from; i < close.length; i++) if (Number.isNaN(close[i])) return true;
  return false;
}

/** The measures that take a period. A week is five sessions. */
export function overPeriod(s: Dated, id: string, n: number, unit: PeriodUnit): number | null {
  const count = s.close.length, price = s.close[count - 1];
  if (price === undefined) return null;
  const sessions = unit === "w" ? 5 * n : n;
  if (id === "vsAverage") return count >= sessions ? percentChange(price, mean(s.close, count - sessions, count)) : null;
  let back = count - 1 - sessions;
  if (unit === "m") {
    const cutoff = monthsBefore(s.time[count - 1]!, n);
    for (back = count - 1; back >= 0 && s.time[back]! > cutoff; back--);
  } else if (hasUnknown(s.close, Math.max(back, 0))) return null;
  return back >= 0 ? percentChange(price, s.close[back]!) : null;
}

/** What needs whole days' volume and range; `full` is the latest finished day, -1 without one. */
function ofFullDay(s: Series, full: number): Record<string, Value> {
  if (full < 0) return { volume: null, volumeVsAverage: null, avgVolume: null, dollarVolume: null, upDownVolume: null, closingRange: null, range: null };
  return fullDayValues(daysBefore(s, full - 1), { close: s.close[full]!, high: s.high[full]!, low: s.low[full]!, volume: s.volume[full]! });
}

/** Whether each average is over the next longer one; null while one is missing. */
function averagesInOrder(closes: number[], lengths: number[]): boolean | null {
  // Only the days since the last one that isn't known.
  const since = closes.slice(closes.findLastIndex(Number.isNaN) + 1), found = lengths.map((length) => sma(since, length).at(-1) ?? null);
  return found.includes(null) ? null : found.every((v, i) => !i || found[i - 1]! > v!);
}

/** For how many months in a row the 200-day average has risen, a month being 20 sessions; null before there are two to compare. */
function averageRising({ close }: Series): number | null {
  const averages: number[] = [];
  for (let end = close.length; end >= 200 && averages.length <= MOST_RISING; end -= 20) averages.push(mean(close, end - 200, end));
  if (averages.length < 2) return null;
  const stops = averages.findIndex((average, i) => i > 0 && averages[i - 1]! <= average);
  if (averages.slice(0, stops < 0 ? averages.length : stops + 1).some(Number.isNaN)) return null;
  return (stops < 0 ? averages.length : stops) - 1;
}

/** How far the stock's price over the index's is from its highest in a year. */
function lineOffHigh(s: Series, year: number, index: ReadonlyMap<string, number>): number | null {
  const line: number[] = [];
  for (let i = year; i < s.close.length; i++) {
    const at = index.get(s.time[i]!);
    if (at) line.push(s.close[i]! / at);
  }
  if (line.some(Number.isNaN)) return null;
  // Half a year at least, and only if it reaches the latest day.
  return line.length >= 126 && index.has(s.time.at(-1)!) ? percentChange(line.at(-1)!, Math.max(...line)) : null;
}

/** The measures that need only the bars, and the index's close by day for the strength line. */
export function priceValues(s: Series, index: ReadonlyMap<string, number>): Record<string, Value> {
  const last = s.close.length - 1, yearAgo = monthsBefore(s.time[last]!, 12);
  let year = last;
  while (year > 0 && s.time[year - 1]! >= yearAgo) year--;
  const price = s.close[last]!;
  const closes = Array.from(s.close.subarray(Math.max(0, last - 199)));
  const line = lineOffHigh(s, year, index);
  return {
    price,
    change: last ? percentChange(price, s.close[last - 1]!) : null,
    shortAverages: averagesInOrder(closes, [10, 21, 50]),
    longAverages: averagesInOrder(closes, [50, 150, 200]),
    [AVERAGE_RISING]: averageRising(s),
    offHigh: percentChange(price, Math.max(...s.high.subarray(year))),
    aboveLow: percentChange(price, Math.min(...s.low.subarray(year))),
    lineOffHigh: line,
    lineHigh: line === null ? null : line >= 0,
    ...ofFullDay(s, fullDay(s)),
  };
}

const DAY = 86_400_000;

/** Which of the changes in earnings are from a loss. */
function lossesIn(quarters: readonly Period[], year: Period | undefined): Record<string, Value> {
  const changes = { yearEpsChange: year, epsChange0: quarters.at(-1), epsChange1: quarters.at(-2), epsChange2: quarters.at(-3), epsChange3: quarters.at(-4) };
  return Object.fromEntries(Object.entries(changes).flatMap(([key, period]) => (period?.epsFromLoss ? [[lossKey(key), true]] : [])));
}

/** Quarterly and yearly changes; nothing once the latest quarter is over 200 days old. */
export function growthValues(quarters: readonly Period[], years: readonly Period[], today: number): Record<string, Value> {
  const age = (p: Period | undefined) => (p ? (today - Date.parse(p.end)) / DAY : NaN);
  const current = age(quarters.at(-1)) >= 0 && age(quarters.at(-1)) <= 200;
  const year = years.findLast((y) => y.eps !== null || y.sales !== null);
  const yearly = age(year) >= 0 && age(year) <= 550 ? year : undefined;
  const values: Record<string, Value> = {
    yearEpsChange: yearly?.epsChange ?? null,
    yearSalesChange: yearly?.salesChange ?? null,
  };
  for (const key of ["eps", "sales"] as const) {
    for (let i = 0; i < 4; i++) values[`${key}Change${i}`] = current ? (quarters.at(-1 - i)?.[`${key}Change`] ?? null) : null;
    const [now, before] = [values[`${key}Change0`], values[`${key}Change1`]];
    values[`${key}Speeding`] = typeof now === "number" && typeof before === "number" ? now > before : null;
  }
  return { ...values, ...lossesIn(quarters.filter(() => current), yearly) };
}

/** How unsteady a company's four-quarter EPS has been, over as many quarters in a row as there are. */
export function unsteadiness(quarters: readonly Period[]): number | null {
  const totals: number[] = [];
  for (let end = quarters.length; end >= 4; end--) {
    const four = quarters.slice(end - 4, end);
    if (four.some((q) => q.eps === null) || Date.parse(four[3]!.end) - Date.parse(four[0]!.end) > 300 * DAY) break;
    totals.unshift(settled(four.reduce((sum, q) => sum + q.eps!, 0)));
  }
  return unsteadinessOf(totals);
}
