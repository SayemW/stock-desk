// Two years of closes for 20 stocks in one answer of Yahoo's. It has no open, high, low, volume, splits or dividends.
import { newYork, sessionBefore } from "./calendar.ts";
import { SPARK, withHead, type SparkAnswer, type SparkEntry } from "./spark.ts";
import { monthsBefore, percentChange } from "./series.ts";
import type { Bar } from "./types.ts";

export const closesUrl = (names: readonly string[]) => `${SPARK}?symbols=${names.map(encodeURIComponent).join(",")}&range=2y&interval=1d`;

/** One stock's closes, a day each. Null is a close that isn't known. */
export interface Closes {
  days: string[];
  close: (number | null)[];
  firstTrade: string | null;
  /** The last day is still trading. */
  partial: boolean;
  /** The highest and lowest price of a year; null where Yahoo's may not be right. */
  high?: number | null;
  low?: number | null;
}

/** Yahoo's own high and low of the year, while a stock's days don't give them. */
export type YearRange = Partial<Record<"high" | "low", number | null>>;
export const fromRange = ({ high, low }: YearRange, bars: readonly Bar[]) =>
  ({ offHigh: high ? percentChange(bars.at(-1)!.close, high) : null, aboveLow: low ? percentChange(bars.at(-1)!.close, low) : null });

/** So far from the highest or lowest close may the year's high or low lie. Further off it can be on other shares. */
const BEYOND = 1.25;
/** So near to it may the close of the day a year ago come at most: Yahoo leaves that day out, and we count it. */
const NEAR = 1.1;

/**
 * The year's high and low that Yahoo names in the head of its answer. It doesn't always put them on new shares after a
 * split, so they have to fit the closes of the year from `yearAgo` on, nearly all known.
 */
export function yearRange({ high, low }: { high?: number | null; low?: number | null }, days: readonly string[], close: readonly (number | null)[], yearAgo: string): { high: number | null; low: number | null } {
  const from = days.findIndex((day) => day >= yearAgo), year = close.slice(from), known = year.filter((c) => c !== null);
  // One day may be lost. A year of trading has about 250.
  if (from < 0 || days[0]! > yearAgo || year.length < 240 || known.length < year.length - 5 || year[0] === null) return { high: null, low: null };
  const top = Math.max(...known), bottom = Math.min(...known), first = year[0]!;
  return {
    high: high && high >= top * 0.9999 && high <= top * BEYOND && first * NEAR < high ? high : null,
    low: low && low <= bottom * 1.0001 && low >= bottom / BEYOND && first / NEAR > low ? low : null,
  };
}

/**
 * A price that about doubled or halved in a day may be a split that Yahoo doesn't list. Only the full answer tells, so
 * until then what the prices before are worth isn't known. A little less than double: on the day of a 2:1 split the stock moves too.
 */
const LARGE = Math.log(1.8);

const isLarge = (close: readonly number[], i: number) => i > 0 && Math.abs(Math.log(close[i]! / close[i - 1]!)) >= LARGE;

function closesOf({ meta, timestamp = [], indicators }: SparkEntry, now: number): Closes | null {
  const list = indicators?.quote?.[0]?.close ?? [], end = meta.currentTradingPeriod?.regular?.end;
  const byDay = new Map(timestamp.flatMap((at, i) => (list[i] ? [[newYork(at * 1000).day, Math.round(list[i] * 10_000) / 10_000] as const] : [])));
  const days = [...byDay.keys()], close = [...byDay.values()], jump = close.findLastIndex((_, i) => isLarge(close, i));
  if (!close.length) return null;
  return {
    // Checked against the closes once each has its session (`onSessions`).
    high: meta.fiftyTwoWeekHigh ?? null, low: meta.fiftyTwoWeekLow ?? null,
    days, close: close.map((c, i) => (i < jump ? null : c)),
    firstTrade: meta.firstTradeDate ? newYork(meta.firstTradeDate * 1000).day : null,
    // By the clock: a stock that hardly trades had its last trade before the bell.
    partial: !!end && newYork(end * 1000).day === days.at(-1) && now < end * 1000,
  };
}

/**
 * By Yahoo's symbol; a stock without closes is left out. For some hours of the night the latest close is only in the answer's
 * head: it's taken from there once that day's session is over, as before that the head's price is no close.
 */
export const readCloses = (answer: SparkAnswer, now = Date.now()): Map<string, Closes> => new Map((withHead(answer, (at) => newYork(at).day).spark.result ?? []).flatMap(({ symbol, response }, i) => {
  const read = response?.[0] && closesOf(response[0], now), closes = read?.partial ? closesOf(answer.spark.result![i]!.response![0]!, now) : read;
  return closes ? [[symbol, closes] as const] : [];
}));

/** Whether most of these stocks lack a day, though they have days before and after: then Yahoo has lost it. */
export function isLost(stocks: Iterable<Closes>, day: string): boolean {
  const asked = [...stocks].filter((s) => s.days[0]! < day && s.days.at(-1)! > day);
  return asked.filter((s) => !s.days.includes(day)).length > asked.length / 2;
}

let known: string[] = [];
/** The sessions from one day to another, both included. */
function sessions(from: string, to: string): string[] {
  if (known.at(-1) !== to) known = [to];
  while (known[0]! > from) known.unshift(sessionBefore(known[0]!));
  return known.slice(known.findIndex((day) => day >= from));
}

/**
 * Each close on its session. This answer leaves days out that the full one has, so a session without one stays as a
 * place that isn't known, but for what `closeOn` knows. `start` is where the answer begins: a stock that traded before has no day missing there by itself.
 */
export function onSessions(closes: Closes, start: string, closeOn: (day: string) => number | null = () => null): Closes {
  const { days, close, firstTrade } = closes, had = new Map(days.map((day, i) => [day, close[i]!]));
  const all = sessions(firstTrade && firstTrade < days[0]! ? start : days[0]!, days.at(-1)!);
  const known = all.map((day) => (had.has(day) ? had.get(day)! : closeOn(day)));
  return { ...closes, days: all, close: known, ...yearRange(closes, all, known, monthsBefore(all.at(-1)!, 12)) };
}

/** For measuring only: all but the close is NaN, for "not known", and so is a lost close. Nothing worked out from it is a number. */
export const barsFrom = ({ days, close, partial }: Closes): Bar[] => days.map((time, i) => ({
  time, open: NaN, high: NaN, low: NaN, close: close[i] ?? NaN, volume: NaN, ...(partial && i === days.length - 1 && { partial: true }),
}));
