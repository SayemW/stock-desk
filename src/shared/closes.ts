// Two years of closes for 20 stocks in one answer of Yahoo's. It has no open, high, low, volume, splits or dividends.
import { isSession, newYork, sessionBefore } from "./calendar.ts";
import { SPARK, type SparkAnswer, type SparkEntry } from "./spark.ts";
import type { Bar } from "./types.ts";

export const closesUrl = (names: readonly string[]) => `${SPARK}?symbols=${names.map(encodeURIComponent).join(",")}&range=2y&interval=1d`;

/** One stock's closes, a day each. Null is a close that isn't known. */
export interface Closes {
  days: string[];
  close: (number | null)[];
  firstTrade: string | null;
  /** The last day is still trading. */
  partial: boolean;
}

/**
 * A price that about doubled or halved in a day may be a split that Yahoo doesn't list. Only the full answer tells, so
 * until then what the prices before are worth isn't known. A little less than double: on the day of a 2:1 split the stock moves too.
 */
const LARGE = Math.log(1.8);

const isLarge = (close: readonly number[], i: number) => i > 0 && Math.abs(Math.log(close[i]! / close[i - 1]!)) >= LARGE;

function closesOf({ meta, timestamp = [], indicators }: SparkEntry): Closes | null {
  const list = indicators?.quote?.[0]?.close ?? [], end = meta.currentTradingPeriod?.regular?.end;
  const byDay = new Map(timestamp.flatMap((at, i) => (list[i] ? [[newYork(at * 1000).day, Math.round(list[i] * 10_000) / 10_000] as const] : [])));
  const days = [...byDay.keys()], close = [...byDay.values()], jump = close.findLastIndex((_, i) => isLarge(close, i));
  if (!close.length) return null;
  return {
    days, close: close.map((c, i) => (i < jump ? null : c)),
    firstTrade: meta.firstTradeDate ? newYork(meta.firstTradeDate * 1000).day : null,
    partial: !!end && newYork(end * 1000).day === days.at(-1) && (meta.regularMarketTime ?? 0) < end,
  };
}

/** By Yahoo's symbol; a stock without closes is left out. */
export const readCloses = ({ spark }: SparkAnswer): Map<string, Closes> => new Map((spark.result ?? []).flatMap(({ symbol, response }) => {
  const closes = response?.[0] && closesOf(response[0]);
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
  return { ...closes, days: all, close: all.map((day) => (had.has(day) ? had.get(day)! : closeOn(day))) };
}

/**
 * Whether closes fetched `at` are on the same shares as figures of the session `day`. This answer doesn't list splits,
 * and one can come with each session, on whose day Yahoo puts all prices on the new shares before the opening.
 */
export function onSameShares(day: string | null, at: number): boolean {
  const today = newYork(at).day;
  return day === (isSession(today) ? today : sessionBefore(today));
}

/** For measuring only: all but the close is NaN, for "not known", and so is a lost close. Nothing worked out from it is a number. */
export const barsFrom = ({ days, close, partial }: Closes): Bar[] => days.map((time, i) => ({
  time, open: NaN, high: NaN, low: NaN, close: close[i] ?? NaN, volume: NaN, ...(partial && i === days.length - 1 && { partial: true }),
}));
