// The price after the close, in the night and before the open. Only shown: whatever is worked out stays with regular trading.
import { closesAt, isOpen, isSession, newYork, OPENS, sessionBefore } from "./calendar.ts";
import { splitSince } from "./live.ts";
import { anew, SPARK, yahooName } from "./spark.ts";

export interface Outside {
  symbol: string;
  when: "after" | "night" | "before";
  price: number;
  /** The last close of regular trading, which the price is compared with. */
  close: number;
  /** When it traded, in ms. */
  at: number;
  /** Yahoo gave no time with it: `at` is when it was asked for. */
  untimed?: true;
}

const FROM = 4 * 60, NIGHT = 20 * 60;
/** Trading goes on for four hours after the close, also after an early one. */
const AFTER = 4 * 60;

/** The day whose trading a moment comes before, or is in or after: from 20:00 on that is the next one. */
function dayOf(at: number) {
  const { day, minutes } = newYork(at);
  return minutes < NIGHT ? { day, minutes, isNight: minutes < FROM } : { day: new Date(Date.parse(day) + 86_400_000).toISOString().slice(0, 10), minutes: 0, isNight: true };
}

/** Which of the three a moment is in; null in regular trading, and where the day it belongs to has none: no night leads into a Saturday or a holiday. */
export function sideOf(at: number): Outside["when"] | null {
  const { day, minutes, isNight } = dayOf(at);
  if (!isSession(day)) return null;
  if (isNight) return "night";
  if (minutes < OPENS) return "before";
  return minutes >= closesAt(day) && minutes < closesAt(day) + AFTER ? "after" : null;
}

const FRESH = 55_000, QUIET = 60 * 60_000;

/** Whether a price asked for at `fetched` has to be asked for again: each minute while these hours last, and once they're over. */
export const outsideStale = (fetched: number, now: number) => now - fetched >= (sideOf(now) || sideOf(fetched) ? FRESH : QUIET);

/** What a price outside regular hours is read from: the day by the minute, as Yahoo mostly dates a bar with its start. Of an hour's bar that is up to an hour before the trade. */
export const outsideUrl = (host: string, name: string) => `${host}/chart/${encodeURIComponent(name)}?range=1d&interval=1m&includePrePost=true`;

/** The same of up to 20 stocks at once, by Yahoo's own symbols. */
export const outsidesUrl = (names: readonly string[], now: number) => `${SPARK}?symbols=${names.map(encodeURIComponent).join(",")}&range=1d&interval=1m&includePrePost=true${anew(now, FRESH)}`;

interface Head {
  regularMarketPrice?: number;
  regularMarketTime?: number;
  /** The latest of all, the night's too, but without its time. */
  fulldayPrice?: number;
  /** Its change against the last close, or against `chartPreviousClose` where nothing has traded since. */
  fulldayChange?: number;
  /** The close of the day before the last one. */
  chartPreviousClose?: number | null;
}
type Day = { meta: Head; timestamp?: number[]; indicators: { quote: { close?: (number | null)[] }[] } };
export interface OutsideAnswer { chart: { result?: Day[] } }
export interface OutsidesAnswer { spark: { result?: { symbol: string; response?: Day[] }[] | null } }

/** Whether no regular trading has begun since: from then on the price says nothing any more. */
export function stillOutside({ when, at }: Pick<Outside, "when" | "at">, now: number): boolean {
  if (isOpen(now)) return false;
  const { day, minutes } = newYork(now), of = newYork(at).day;
  // The same day still leads to its opening.
  if (when !== "after") { const next = dayOf(now); return next.day === dayOf(at).day && next.minutes < OPENS; }
  return of === (isSession(day) && minutes >= closesAt(day) ? day : sessionBefore(day));
}

/**
 * Whether its close is on other shares than `close`, the page's own. On the morning of a split Yahoo has the price on the new
 * shares already and the close beside it still on the old ones, so the change would be the split's. A few cents apart is no split.
 */
export const isSplitApart = (outside: Pick<Outside, "close">, close: number) => splitSince(outside.close, close) !== 1 || splitSince(close, outside.close) !== 1;

/**
 * The last close, which the price is compared with. On the morning of a split it can be on the old shares still, with no split listed,
 * while the change beside the latest price is already from the close on the new ones: then it's that one.
 * Not for a price of the evening before, when no split has begun.
 */
function closeOf({ regularMarketPrice: close, fulldayPrice: latest, fulldayChange: change, chartPreviousClose: older }: Head): number | undefined {
  const named = latest && change != null ? toPlaces(latest - change) : 0, isOlder = !!older && Math.abs(named / older - 1) < 0.01;
  return close && named > 0 && !isOlder && isSplitApart({ close: named }, close) ? named : close;
}

/** A stock that hasn't traded in the night still has its close there, or its last price of the evening. */
function ofNight(symbol: string, head: Head, evening: Outside | null, now: number): Outside | null {
  const close = closeOf(head), latest = head.fulldayPrice;
  if (sideOf(now) !== "night" || !close || !latest || latest === close) return null;
  const price = toPlaces(latest);
  return price === evening?.price ? null : { symbol, when: "night", price, close, at: now, untimed: true };
}

/** Null where the last trade was in regular hours, as with many small stocks, and once regular trading is on again. */
export function readOutside(symbol: string, answer: OutsideAnswer, now: number): Outside | null {
  const evening = lastTimed(symbol, answer, now), meta = answer.chart.result?.[0]?.meta;
  return (meta && ofNight(symbol, meta, evening, now)) ?? evening;
}

/** Of those of these stocks that have one. */
export function readOutsides(symbols: readonly string[], { spark }: OutsidesAnswer, now: number): Map<string, Outside> {
  const days = new Map((spark.result ?? []).map(({ symbol, response }) => [symbol, response] as const));
  return new Map(symbols.flatMap((symbol) => {
    const outside = readOutside(symbol, { chart: { result: days.get(yahooName(symbol)) } }, now);
    return outside ? [[symbol, outside] as const] : [];
  }));
}

/** How much older than a price without a time one with its time may be, and still take its place. */
const SLACK = 2 * 60_000;

/** Whether a price takes the place of another of the same stock. One without its time does only where it is another price, and the other isn't of just now. */
export function isLater(next: Outside, had: Outside): boolean {
  if (next.untimed) return next.price !== had.price && next.at - had.at > SLACK;
  return next.at >= had.at - (had.untimed && next.when === "night" ? SLACK : 0);
}

const toPlaces = (price: number) => Math.round(price * 10_000) / 10_000;

function lastTimed(symbol: string, answer: OutsideAnswer, now: number): Outside | null {
  const result = answer.chart.result?.[0];
  const prices = result?.indicators.quote[0]?.close ?? [], last = prices.findLastIndex((x) => x != null);
  if (!result?.timestamp || last < 0) return null;
  const seconds = result.timestamp[last]!, at = seconds * 1000, when = sideOf(at), close = when === "after" ? result.meta.regularMarketPrice : closeOf(result.meta);
  // The closing price itself can be dated some minutes after the close.
  if (!when || !close || seconds <= (result.meta.regularMarketTime ?? 0) || !stillOutside({ when, at }, now)) return null;
  return { symbol, when, price: toPlaces(prices[last]!), close, at };
}
