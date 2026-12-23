// The price after the close and before the open. Only shown: whatever is worked out stays with regular trading.
import { closesAt, isOpen, isSession, newYork, sessionBefore } from "./calendar.ts";

export interface Outside {
  symbol: string;
  when: "after" | "before";
  price: number;
  /** The last close of regular trading, which the price is compared with. */
  close: number;
  /** When it traded, in ms. */
  at: number;
}

const FROM = 4 * 60, OPENS = 9 * 60 + 30;
/** Trading goes on for four hours after the close, also after an early one. */
const AFTER = 4 * 60;

/** Which of the two a moment is in; null in regular trading, at night and on days without any. */
export function sideOf(at: number): Outside["when"] | null {
  const { day, minutes } = newYork(at);
  if (!isSession(day)) return null;
  if (minutes >= FROM && minutes < OPENS) return "before";
  return minutes >= closesAt(day) && minutes < closesAt(day) + AFTER ? "after" : null;
}

const FRESH = 55_000, QUIET = 60 * 60_000;

/** Whether a price asked for at `fetched` has to be asked for again: each minute while these hours last, and once they're over. */
export const outsideStale = (fetched: number, now: number) => now - fetched >= (sideOf(now) || sideOf(fetched) ? FRESH : QUIET);

/** What a price outside regular hours is read from: the day in hours, whose last entry has the time of the last trade. */
export const outsideUrl = (host: string, name: string) => `${host}/chart/${encodeURIComponent(name)}?range=1d&interval=60m&includePrePost=true`;

export interface OutsideAnswer {
  chart: { result?: { meta: { regularMarketPrice?: number; regularMarketTime?: number }; timestamp?: number[]; indicators: { quote: { close?: (number | null)[] }[] } }[] };
}

/** Whether no regular trading has begun since: from then on the price says nothing any more. */
export function stillOutside({ when, at }: Pick<Outside, "when" | "at">, now: number): boolean {
  const { day, minutes } = newYork(now), of = newYork(at).day;
  if (isOpen(now)) return false;
  if (when === "before") return of === day && minutes < OPENS;
  return of === (isSession(day) && minutes >= closesAt(day) ? day : sessionBefore(day));
}

/** Null where the last trade was in regular hours, as with many small stocks, and once regular trading is on again. */
export function readOutside(symbol: string, answer: OutsideAnswer, now: number): Outside | null {
  const result = answer.chart.result?.[0], close = result?.meta.regularMarketPrice;
  const prices = result?.indicators.quote[0]?.close ?? [], last = prices.findLastIndex((x) => x != null);
  if (!result?.timestamp || !close || last < 0) return null;
  const seconds = result.timestamp[last]!, at = seconds * 1000, when = sideOf(at);
  // The closing price itself can be dated some minutes after the close.
  if (!when || seconds <= (result.meta.regularMarketTime ?? 0) || !stillOutside({ when, at }, now)) return null;
  return { symbol, when, price: Math.round(prices[last]! * 10_000) / 10_000, close, at };
}
