// Prices while the market trades: what the server answers, and how they join the daily bars.
import { closesAt, isSession, newYork, sessionBefore } from "./calendar.ts";
import type { Bar, History } from "./types.ts";

export interface LiveQuote {
  price: number;
  /** Percent from the close before; null when that isn't known. */
  change: number | null;
  /** When it traded, in ms. */
  at: number;
}

/** "after" is the evening of a trading day, once closing prices are final. */
export type Phase = "open" | "after" | "closed";

export interface LiveAnswer {
  phase: Phase;
  /** Only stocks that have traded today. */
  quotes: Record<string, LiveQuote>;
  /** Today's bar so far for the stock on the chart. */
  today: Today | null;
}

/** The most symbols in one request, the stock on the chart included. */
export const MOST_LIVE = 80;

const OPENS = 9 * 60 + 30;
/** Minutes after the close by which the closing auction has printed everywhere. */
const SETTLE = 10;

export function phaseAt(now: number): Phase {
  const { day, minutes } = newYork(now);
  if (!isSession(day) || minutes < OPENS) return "closed";
  return minutes < closesAt(day) + SETTLE ? "open" : "after";
}

/** When today's closing prices became final, in ms. Only means something in the "after" phase. */
export function settledAt(now: number): number {
  const { day, minutes } = newYork(now);
  return Math.floor(now / 60_000 - (minutes - closesAt(day) - SETTLE)) * 60_000;
}

/** Today so far. `previousClose` is on today's share count, also where a split has just taken effect. */
export interface Today { symbol: string; bar: Bar; previousClose: number | null }

/**
 * How many old shares make a new one, where the close before that Yahoo gives today is a split away
 * from the one in the history; 1 where it isn't. Yahoo's older bars can miss a split for its first day.
 */
export function splitSince(stored: number, previousClose: number): number {
  const ratio = previousClose / stored;
  const size = Math.max(ratio, 1 / ratio);
  // 5:4, 4:3, 3:2 and 5:2, or a whole number of shares. Anything else is no split, but another price.
  const whole = [1.25, 4 / 3, 1.5, 2.5, Math.max(2, Math.round(size))].find((n) => Math.abs(size / n - 1) < 0.01);
  if (!whole) return 1;
  return ratio > 1 ? whole : 1 / whole;
}

/** The bars before today on today's share count. */
function onTodaysShares(bars: Bar[], previousClose: number | null): Bar[] {
  const last = bars.at(-1);
  const ratio = last && previousClose ? splitSince(last.close, previousClose) : 1;
  if (ratio === 1) return bars;
  return bars.map((b) => ({
    ...b, open: b.open * ratio, high: b.high * ratio, low: b.low * ratio, close: b.close * ratio, volume: b.volume / ratio,
  }));
}

/**
 * The history with today's bar put in, or as it was if the bar is older than what's there. Null when
 * days between are missing or unfinished, or when it was fetched before today, and so may miss them.
 * A page left open overnight has all of these: load the history again.
 */
export function withToday(history: History, { bar, previousClose }: Pick<Today, "bar" | "previousClose">): History | null {
  const last = history.bars.at(-1);
  if (last && bar.time < last.time) return history;
  if (newYork(Date.parse(history.fetchedAt)).day < bar.time) return null;
  const before = last?.time === bar.time ? history.bars.slice(0, -1) : history.bars;
  const latest = before.at(-1);
  // Only the close of the session before can be compared with the one Yahoo gives today.
  const follows = !latest || (!latest.partial && latest.time === sessionBefore(bar.time));
  if (!follows) return last?.time === bar.time ? { ...history, bars: [...before, bar] } : null;
  return { ...history, bars: [...onTodaysShares(before, previousClose), bar] };
}

/** The index with its latest price put in; null where `withToday` is. A quote has no volume or opening price. */
export function withPrice(history: History, { price, at }: LiveQuote): History | null {
  const { day: time } = newYork(at);
  const last = history.bars.at(-1);
  const so = last?.time === time ? last : { time, open: price, high: price, low: price, volume: 0 };
  const bar = { ...so, high: Math.max(so.high, price), low: Math.min(so.low, price), close: price, partial: true };
  return withToday(history, { bar, previousClose: null });
}

const clock = new Intl.DateTimeFormat("en-GB", { timeZone: "America/New_York", hour: "2-digit", minute: "2-digit" });

/** "12:41 in New York", for the newest of the prices; "" if there are none. */
export function pricesAsOf(answer: LiveAnswer): string {
  const times = Object.values(answer.quotes).map((q) => q.at);
  return times.length ? `${clock.format(Math.max(...times))} in New York` : "";
}
