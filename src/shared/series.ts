import type { Bar, Period } from "./types.ts";
import { hasVolume, NOT_KNOWN, shares } from "./volume.ts";

export type Timeframe = "D" | "W" | "M";

/** The Monday of a day's week, or the first of its month. */
function bucket(day: string, timeframe: "W" | "M"): string {
  if (timeframe === "M") return day.slice(0, 7);
  const d = new Date(`${day}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() - ((d.getUTCDay() + 6) % 7));
  return d.toISOString().slice(0, 10);
}

/** Weekly or monthly bars from daily ones. Each is dated by its last trading day. With a day whose volume isn't known, theirs isn't either. */
export function aggregate(daily: Bar[], timeframe: Timeframe): Bar[] {
  if (timeframe === "D") return daily;
  const out: Bar[] = [];
  let key = "", isKnown = true;
  for (const bar of daily) {
    const k = bucket(bar.time, timeframe);
    const last = out.at(-1);
    if (!last || k !== key) {
      out.push({ ...bar });
      key = k;
      isKnown = hasVolume(bar);
    } else {
      last.time = bar.time;
      last.high = Math.max(last.high, bar.high);
      last.low = Math.min(last.low, bar.low);
      last.close = bar.close;
      isKnown &&= hasVolume(bar);
      last.volume = isKnown ? last.volume + bar.volume : NOT_KNOWN;
      if (bar.partial) last.partial = true;
    }
  }
  return out;
}

/** Simple moving average; null until there are `length` values. */
export function sma(values: number[], length: number): (number | null)[] {
  let sum = 0;
  return values.map((v, i) => {
    sum += v;
    if (i >= length) sum -= values[i - length]!;
    return i >= length - 1 ? sum / length : null;
  });
}

/** The mean volume of so many bars up to each, over those whose volume is known; null until there are as many, or where none is. */
export function averageVolume(bars: readonly Bar[], length: number): (number | null)[] {
  const known = sma(bars.map((b) => Number(hasVolume(b))), length);
  return sma(bars.map((b) => shares(b.volume)), length).map((volume, i) => (known[i] ? volume! / known[i] : null));
}

/** The stock's close divided by the index's on the same day; days the index lacks are left out. */
export function relativeStrength(bars: Bar[], index: Bar[]): { time: string; value: number }[] {
  const closes = new Map(index.map((b) => [b.time, b.close]));
  return bars.flatMap((b) => {
    const c = closes.get(b.time);
    return c ? [{ time: b.time, value: b.close / c }] : [];
  });
}

export function percentChange(now: number, before: number): number {
  return ((now - before) / Math.abs(before)) * 100;
}

/** The close that a bar's price is compared with: Yahoo's own for today, where there is one, or else that of the bar before. */
export const closeBefore = (bar: Pick<Bar, "closeBefore">, previous: Bar | undefined): number | null => bar.closeBefore ?? previous?.close ?? null;

/** A bar's change in percent, the same wherever it stands. */
export function changeOf(bar: Bar, previous: Bar | undefined): number | null {
  const before = closeBefore(bar, previous);
  return before ? percentChange(bar.close, before) : null;
}

/** Earnings against those of a year before, in percent of the size of those; from nothing there is no percentage. */
export function epsChangeFrom(now: number | null | undefined, before: number | null | undefined): Pick<Period, "epsChange" | "epsFromLoss"> {
  if (now == null || !before) return { epsChange: null };
  return { epsChange: percentChange(now, before), ...(before < 0 && { epsFromLoss: true }) };
}

/** The latest bar whose day has finished trading, for what needs the whole day's volume. */
export function lastFullDay(daily: Bar[]): Bar {
  return daily.findLast((b) => !b.partial) ?? daily.at(-1)!;
}

/** The same date so many months before; the last one of a month that is too short for it. */
export function monthsBefore(day: string, months: number): string {
  const [y, m, d] = day.split("-").map(Number) as [number, number, number];
  const at = new Date(Date.UTC(y, m - 1 - months, 1));
  // The end of a shorter month stands for a day it doesn't have.
  const last = new Date(Date.UTC(at.getUTCFullYear(), at.getUTCMonth() + 1, 0)).getUTCDate();
  at.setUTCDate(Math.min(d, last));
  return at.toISOString().slice(0, 10);
}

/** Sessions a new high or low is measured against. */
const YEAR = 252;

/**
 * Whether the latest day went over every high, or under every low, of the 252 sessions before it,
 * even if the close came back. Neither for a stock without that many.
 */
export function yearExtremes(daily: readonly Bar[]): { high: boolean; low: boolean } {
  const last = daily.at(-1), before = daily.slice(-YEAR - 1, -1);
  if (!last || before.length < YEAR) return { high: false, low: false };
  return { high: before.every((b) => b.high < last.high), low: before.every((b) => b.low > last.low) };
}

/** Sessions in the average daily range. */
export const RANGE_DAYS = 21;

/** A day's true range as a percent of the close before (`before`): high less low, stretched to that close where it is outside. */
export const trueRange = (high: number, low: number, before: number) =>
  (100 * (Math.max(high, before) - Math.min(low, before))) / before;

/** How far the stock usually moves in a day: the mean of 21 days' true ranges, each a percent of the close before it. A day still trading is left out. */
export function dailyRange(daily: readonly Bar[]): number | null {
  const full = daily.filter((b) => !b.partial).slice(-RANGE_DAYS - 1);
  if (full.length <= RANGE_DAYS || full.some((b) => b.close <= 0)) return null;
  return full.slice(1).reduce((sum, b, i) => sum + trueRange(b.high, b.low, full[i]!.close), 0) / RANGE_DAYS;
}

/** Figures for a table row, from daily bars. */
export function priceFigures(daily: Bar[]) {
  const last = daily.at(-1)!;
  const previous = daily.at(-2);
  const day = lastFullDay(daily);
  const earlier = daily.slice(0, daily.lastIndexOf(day)).slice(-50);
  const average = averageVolume(earlier, 50).at(-1);
  const cutoff = monthsBefore(last.time, 12);
  const yearAgo = daily.findLast((b) => b.time <= cutoff);
  const high = Math.max(...daily.filter((b) => b.time >= cutoff).map((b) => b.high));
  return {
    price: last.close,
    change: previous ? percentChange(last.close, previous.close) : null,
    volumeVsAverage: average && hasVolume(day) ? percentChange(day.volume, average) : null,
    offHigh: percentChange(last.close, high),
    yearChange: yearAgo ? percentChange(last.close, yearAgo.close) : null,
  };
}

/** Whether no bar within `span` of bar `i` beats it. Of equal ones the first is the turn. */
function isTurn(values: readonly number[], i: number, span: number): boolean {
  const value = values[i]!;
  for (let j = Math.max(0, i - span); j < i; j++) if (values[j]! >= value) return false;
  for (let j = Math.min(values.length - 1, i + span); j > i; j--) if (values[j]! > value) return false;
  return true;
}

/**
 * The bars where prices turned: the highest high (or lowest low) of the `span` bars either side.
 * The latest bars don't count until half as many have followed, as a turn there isn't one yet.
 */
export function turns(bars: readonly Bar[], span: number): { highs: number[]; lows: number[] } {
  const settled = [...bars.keys()].slice(0, Math.max(0, bars.length - Math.ceil(span / 2)));
  const high = bars.map((b) => b.high), low = bars.map((b) => -b.low);
  return { highs: settled.filter((i) => isTurn(high, i, span)), lows: settled.filter((i) => isTurn(low, i, span)) };
}
