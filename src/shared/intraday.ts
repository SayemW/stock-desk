// Prices within the day: what the server answers, and the bars it puts together.
import { closesAt, isSession, newYork } from "./calendar.ts";
import { splitSince } from "./live.ts";
import { isSplitApart } from "./outside-hours.ts";
import type { Bar } from "./types.ts";

/** Minutes in a bar. */
export const EVERY = [1, 5, 15, 30, 60] as const;
export type Every = (typeof EVERY)[number];
/**
 * As far back as Yahoo goes for each. It counts 730 sessions, but for a stock first traded within
 * them it starts at that day, and refuses if that's over 730 days ago: then two years are asked for.
 */
export const RANGES: Record<Every, string[]> = { 1: ["7d"], 5: ["60d"], 15: ["60d"], 30: ["60d"], 60: ["730d", "2y"] };

export interface IntradayBar {
  /** When the bar starts, in UTC seconds. */
  at: number;
  open: number;
  high: number;
  low: number;
  close: number;
  volume: number;
}

export interface Intraday {
  symbol: string;
  every: Every;
  /** The close of the session before the first bar; null when that isn't known. */
  previousClose: number | null;
  /** Regular hours only, oldest first. The last one may still be trading. */
  bars: IntradayBar[];
  fetchedAt: string;
}

/** Yahoo's answer about prices within the day. */
export interface MinutesAnswer {
  chart: { result?: {
    meta: { chartPreviousClose?: number | null };
    timestamp?: number[];
    indicators: { quote: Partial<Record<"open" | "high" | "low" | "close" | "volume", (number | null)[]>>[] };
  }[] };
}

const round = (x: number) => Math.round(x * 10_000) / 10_000;

/** The entries Yahoo has prices for; a bar in which nothing traded comes as nulls. */
export function parseEntries(answer: MinutesAnswer): IntradayBar[] {
  const result = answer.chart.result?.[0];
  const quote = result?.indicators.quote[0] ?? {};
  return (result?.timestamp ?? []).flatMap((at, i) => {
    const open = quote.open?.[i], high = quote.high?.[i], low = quote.low?.[i], close = quote.close?.[i];
    if (open == null || high == null || low == null || close == null) return [];
    return [{ at, open: round(open), high: round(high), low: round(low), close: round(close), volume: quote.volume?.[i] ?? 0 }];
  });
}

const OPENS = 9 * 60 + 30;

/** The start of the bar that a moment belongs to, counted from the open; null outside regular hours. */
export function barStart(at: number, every: Every): number | null {
  const { day, minutes } = newYork(at * 1000);
  const close = closesAt(day);
  if (!isSession(day) || minutes < OPENS || minutes > close) return null;
  // The closing price is stamped with the close itself, and ends the last bar.
  const within = Math.min(minutes, close - 1) - OPENS;
  return at - (at % 60) - (minutes - OPENS - (within - (within % every))) * 60;
}

/**
 * From the bell to the first trade on a split's first day, Yahoo's closing price of the day before can be on the old shares still,
 * behind bars that are on the new ones. The daily chart has that close.
 */
const isLeftOver = (entry: IntradayBar, last: IntradayBar | undefined): boolean => {
  if (!last || !isSplitApart(entry, last.close)) return false;
  const { day, minutes } = newYork(entry.at * 1000);
  return minutes === closesAt(day) && dayOf(last) === day;
};

/** Bars on the grid from entries in order, several of which may fall in one: the latest is a price of just now. */
export function onGrid(entries: readonly IntradayBar[], every: Every): IntradayBar[] {
  const bars: IntradayBar[] = [];
  for (const entry of entries) {
    const at = barStart(entry.at, every);
    const last = bars.at(-1);
    if (at === null || isLeftOver(entry, last)) continue;
    if (last?.at !== at) {
      bars.push({ ...entry, at });
      continue;
    }
    last.high = Math.max(last.high, entry.high);
    last.low = Math.min(last.low, entry.low);
    last.close = entry.close;
    last.volume += entry.volume;
  }
  return bars;
}

/** The bars with trades put on, of which `at` is in ms. Those of another day than the last bar's, or from before it, are left out. */
export function withTrades(bars: readonly IntradayBar[], every: Every, trades: readonly { price: number; at: number }[]): IntradayBar[] {
  const found = [...bars], day = found.length ? dayOf(found.at(-1)!) : "";
  for (const { price, at } of trades) {
    const start = barStart(Math.floor(at / 1000), every), last = found.at(-1);
    if (start === null || !last || start < last.at || newYork(at).day !== day) continue;
    if (start > last.at) found.push({ at: start, open: price, high: price, low: price, close: price, volume: 0 });
    else found[found.length - 1] = { ...last, high: Math.max(last.high, price), low: Math.min(last.low, price), close: price };
  }
  return found;
}

/** The older bars with newer ones in place of those from their start on. */
export function joined(older: readonly IntradayBar[], newer: readonly IntradayBar[]): IntradayBar[] {
  const from = newer[0]?.at ?? Infinity;
  return [...older.filter((b) => b.at < from), ...newer];
}

/** The day in New York on which it traded. */
export const dayOf = (bar: IntradayBar) => newYork(bar.at * 1000).day;

/** Prices with everything before `day` on that day's shares. */
export function afterSplit(prices: Intraday, day: string, ratio: number): Intraday {
  const { bars, previousClose } = prices;
  return { ...prices, previousClose: previousClose && previousClose * ratio, bars: bars.map((b) => dayOf(b) >= day ? b : {
    at: b.at, open: b.open * ratio, high: b.high * ratio, low: b.low * ratio, close: b.close * ratio, volume: Math.round(b.volume / ratio),
  }) };
}

/**
 * On a split's first day Yahoo's bars before it are still on the old shares, where the daily ones are
 * right already. So the close of the day before tells whether there was one.
 */
export function onDailyShares(prices: Intraday, daily: readonly Bar[]): Intraday {
  const last = prices.bars.at(-1), day = last && dayOf(last), before = day && prices.bars.findLast((bar) => dayOf(bar) !== day);
  const close = before && daily.findLast((bar) => bar.time === dayOf(before))?.close;
  const by = close ? splitSince(before.close, close) : 1;
  return by === 1 ? prices : afterSplit(prices, day!, by);
}
