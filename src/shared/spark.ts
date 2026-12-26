// Yahoo's answer about a day of up to 20 stocks at once. Its older address, as only that has the day's volume, high and low.
import { newYork } from "./calendar.ts";
import { isOfRange } from "./day-range.ts";

export const SPARK = "https://query1.finance.yahoo.com/v7/finance/spark";
/** Yahoo refuses more than this in one request. */
export const SPARK_MOST = 20;

/** Yahoo writes BRK.B as BRK-B. */
export const yahooName = (symbol: string) => symbol.replace(".", "-");

export interface SparkEntry {
  meta: { chartPreviousClose?: number | null; regularMarketVolume?: number | null; regularMarketDayHigh?: number | null; regularMarketDayLow?: number | null;
    fiftyTwoWeekHigh?: number | null; fiftyTwoWeekLow?: number | null; firstTradeDate?: number | null; regularMarketTime?: number; regularMarketPrice?: number | null; currentTradingPeriod?: { regular?: { end: number } } };
  timestamp?: number[];
  indicators?: { quote?: { close?: (number | null)[] }[] };
}
export interface SparkAnswer { spark: { result?: { symbol: string; response?: SparkEntry[] }[] | null } }

/** A stock's latest day so far. What Yahoo doesn't give is null. */
export interface SparkDay {
  price: number;
  /** When it last traded, in ms. */
  at: number;
  previousClose: number | null;
  high: number | null;
  low: number | null;
  volume: number | null;
  /** The answer's head is of an earlier day than the price, as for CSTE on 24 December 2026: what else it says is that day's, and left out. */
  isBare?: true;
}

/**
 * Yahoo's own store hands out the same address again for five minutes, seven at the worst, whatever a header
 * says. With the time in the address, cut to `every` ms, an answer is never older than that, and those who ask
 * within it still share one.
 */
export const anew = (now: number, every: number) => `&_=${Math.floor(now / every)}`;

/** Less than the rows' pace, so that each time they ask is a new one. */
const EVERY = 15_000;

/** By Yahoo's own symbols, which have a dash for a dot. */
export const sparkUrl = (names: readonly string[], now: number) => `${SPARK}?symbols=${names.map(encodeURIComponent).join(",")}&range=1d&interval=1d${anew(now, EVERY)}`;

/** The last month's closes; its head has the latest day, too. */
export const monthUrl = (names: readonly string[], now: number) => `${SPARK}?symbols=${names.map(encodeURIComponent).join(",")}&range=1mo&interval=1d${anew(now, EVERY)}`;

function dayOf({ meta, timestamp, indicators }: SparkEntry): SparkDay | null {
  const price = indicators?.quote?.[0]?.close?.at(-1), seconds = timestamp?.at(-1);
  if (price == null || seconds == null) return null;
  const previousClose = meta.chartPreviousClose || null, head = meta.regularMarketTime;
  if (head !== undefined && newYork(head * 1000).day < newYork(seconds * 1000).day) return { price, at: seconds * 1000, previousClose: null, high: null, low: null, volume: null, isBare: true };
  return {
    price, at: seconds * 1000, previousClose,
    high: meta.regularMarketDayHigh ?? null, low: meta.regularMarketDayLow ?? null, volume: meta.regularMarketVolume ?? null,
  };
}

/** The day of each stock that Yahoo has a price for, by Yahoo's symbol. */
export const readSpark = ({ spark }: SparkAnswer): Map<string, SparkDay> => new Map((spark.result ?? []).flatMap(({ symbol, response }) => {
  const day = response?.[0] && dayOf(response[0]);
  return day ? [[symbol, day] as const] : [];
}));

/**
 * The day of each stock's last trade, by the answer's head. Those are left out of which it doesn't say, or whose list has a
 * later day than that, with a price or without.
 */
export function lastTrades({ spark }: SparkAnswer, dayOf: (at: number) => string): Map<string, string> {
  return new Map((spark.result ?? []).flatMap(({ symbol, response }) => {
    const { meta, timestamp } = response?.[0] ?? {}, at = meta?.regularMarketTime, day = at && dayOf(at * 1000), listed = timestamp?.at(-1);
    return day && !(listed && dayOf(listed * 1000) > day) ? [[symbol, day] as const] : [];
  }));
}

/** The price in an answer's head where that is about its latest day, by `dayOf`, and of the day's range. */
function closeInHead({ meta, timestamp }: SparkEntry, dayOf: (at: number) => string): number | null {
  const { regularMarketPrice: price, regularMarketTime: at, regularMarketDayHigh: high, regularMarketDayLow: low } = meta, last = timestamp?.at(-1);
  if (!last || !price || !at || !high || !low || dayOf(at * 1000) !== dayOf(last * 1000)) return null;
  return isOfRange(price, high, low) ? price : null;
}

/**
 * With the latest day's close out of the answer's head where the list lacks it, as Yahoo has it for some hours of the night
 * (`closesOf` in yahoo-chart.ts does the same for the full answer).
 */
export function withHead({ spark }: SparkAnswer, dayOf: (at: number) => string): SparkAnswer {
  const filled = (entry: SparkEntry): SparkEntry => {
    const close = entry.indicators?.quote?.[0]?.close;
    if (!close || close.length !== entry.timestamp?.length || close.at(-1) != null) return entry;
    const price = closeInHead(entry, dayOf);
    return price === null ? entry : { ...entry, indicators: { quote: [{ close: close.with(-1, price) }] } };
  };
  return { spark: { result: (spark.result ?? []).map(({ symbol, response }) => ({ symbol, response: response?.map(filled) })) } };
}
