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
  today: { symbol: string; bar: Bar } | null;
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

/**
 * The history with today's bar put in, or as it was if the bar is older than what's there. Null when
 * days between are missing or unfinished, or when it was fetched before today, and so doesn't know of
 * a split that took effect since. A page left open overnight has all of these: load the history again.
 */
export function withToday(history: History, bar: Bar): History | null {
  const last = history.bars.at(-1);
  if (last && bar.time < last.time) return history;
  if (newYork(Date.parse(history.fetchedAt)).day < bar.time) return null;
  if (last?.time === bar.time) return { ...history, bars: [...history.bars.slice(0, -1), bar] };
  if (last && (last.partial || last.time !== sessionBefore(bar.time))) return null;
  return { ...history, bars: [...history.bars, bar] };
}

/** The index with its latest price put in; null where `withToday` is. A quote has no volume or opening price. */
export function withPrice(history: History, { price, at }: LiveQuote): History | null {
  const { day: time } = newYork(at);
  const last = history.bars.at(-1);
  const so = last?.time === time ? last : { time, open: price, high: price, low: price, volume: 0 };
  return withToday(history, { ...so, high: Math.max(so.high, price), low: Math.min(so.low, price), close: price, partial: true });
}

const clock = new Intl.DateTimeFormat("en-GB", { timeZone: "America/New_York", hour: "2-digit", minute: "2-digit" });

/** "12:41 in New York", for the newest of the prices; "" if there are none. */
export function pricesAsOf(answer: LiveAnswer): string {
  const times = Object.values(answer.quotes).map((q) => q.at);
  return times.length ? `${clock.format(Math.max(...times))} in New York` : "";
}
