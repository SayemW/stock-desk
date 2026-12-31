// A day in the middle that Yahoo lists without a price, as it did for every stock with 22 December 2026 a day later.
// By the hour it still has such a day, so the day is put together from that.
import { newYork } from "./calendar.ts";
import type { IntradayBar } from "./intraday.ts";
import type { Bar, History } from "./types.ts";
import { wholeShares } from "./volume.ts";
import { dayIn, type ChartAnswer } from "./yahoo-chart.ts";

/** So many days back one is put together: the hours that are asked for reach a month. */
export const BY_HOURS = 10;
/** Days that both have, to see by how much they differ. Fewer can't show that they are on the same shares. */
const COMMON = 3;
/** So far apart, as a part, may the day's range be by the hour and still be the same prices. */
const CLOSE = 0.005;

/** The days listed without a price, or those of the `last` so many, but for the very latest, which can be to come and is asked for by itself (`emptyDay`). */
export function lostDays(answer: ChartAnswer, all: History, last = Infinity): string[] {
  const result = answer.chart.result?.[0], had = new Set(all.bars.map((b) => b.time)), first = all.bars[0]?.time;
  if (!result?.timestamp || first === undefined) return [];
  const listed = result.timestamp.slice(-last - 1, -1).map(dayIn(result));
  return [...new Set(listed)].filter((day) => day > first && !had.has(day));
}

/** `all` with these days in their places. */
export function withDays(all: History, days: readonly Bar[]): History {
  return days.length ? { ...all, bars: [...all.bars, ...days].sort((a, b) => a.time.localeCompare(b.time)) } : all;
}

const middle = (found: number[]) => found.toSorted((a, b) => a - b)[found.length >> 1]!;

/** How many of today's shares one was when `day` was stored, by the close that both have before it: 1, or by the splits since that aren't in it yet, the latest first. Null where none fits. */
function sharesSince(day: string, had: ReadonlyMap<string, Bar>, { bars, splits }: History): number | null {
  const before = bars.findLast((b) => b.time < day), known = before && had.get(before.time);
  if (!known || known.partial) return null;
  const since = [1];
  for (const { ratio } of splits.filter((s) => s.date > day).toSorted((a, b) => b.date.localeCompare(a.date))) since.push(since.at(-1)! * ratio);
  return since.find((by) => Math.abs((before.close * by) / known.close - 1) <= 1e-3) ?? null;
}

const round = (x: number) => Math.round(x * 10_000) / 10_000;
const onShares = (b: Bar, by: number): Bar => (by === 1 ? b : { ...b, open: round(b.open / by), high: round(b.high / by), low: round(b.low / by), close: round(b.close / by), volume: wholeShares(b.volume * by) });

/**
 * Those of the lost days that were stored whole, on the shares of today: the day before each has the same close in both,
 * or one that a split since explains. An index's volume isn't kept: in the evening Yahoo may have given half of it.
 */
export function storedDays(all: History, lost: readonly string[], stored: readonly Bar[]): Bar[] {
  const had = new Map(stored.map((b) => [b.time, b]));
  return lost.flatMap((day) => {
    const bar = had.get(day), by = bar && !bar.partial ? sharesSince(day, had, all) : null;
    return bar && by !== null ? [all.symbol.startsWith("^") ? { ...bar, volume: 0 } : onShares(bar, by)] : [];
  });
}

function wholeDays(hours: readonly IntradayBar[]): Map<string, Bar> {
  const days = new Map<string, Bar>();
  for (const { at, open, high, low, close } of hours) {
    const time = newYork(at * 1000).day, day = days.get(time);
    if (!day) days.set(time, { time, open, high, low, close, volume: 0 });
    else Object.assign(day, { high: Math.max(day.high, high), low: Math.min(day.low, low), close });
  }
  return days;
}

/**
 * `bar` with the close that Yahoo names for its day, where that can be right: further off, it may be on other shares. The hours
 * lack the closing auction, so it may lie outside their range. For some indexes Yahoo has named another day's.
 */
function withClose(symbol: string, bar: Bar, named: number | undefined): Bar {
  if (named === undefined || Math.abs(named / bar.close - 1) > (symbol.startsWith("^") ? 1e-3 : 0.1)) return bar;
  return { ...bar, high: Math.max(bar.high, named), low: Math.min(bar.low, named), close: named };
}

/**
 * The lost days by their hours. Open, high and low are the day's own. The close is the one in `closes`, by day, or
 * else the last hour's. The volume would lack the auctions, so it's 0 for "not known" (`hasVolume`): an estimate
 * never passes for the real thing. No day where the hours are on other shares than the days.
 */
export function fromHours(all: History, lost: readonly string[], hours: readonly IntradayBar[], closes: ReadonlyMap<string, number>): Bar[] {
  const made = wholeDays(hours), both = all.bars.flatMap((bar) => {
    const same = bar.partial ? undefined : made.get(bar.time);
    return same && bar.high > 0 ? [same.high / bar.high] : [];
  }).slice(-BY_HOURS);
  if (both.length < COMMON || Math.abs(middle(both) - 1) > CLOSE) return [];
  return lost.flatMap((day) => {
    const bar = made.get(day);
    return bar ? [withClose(all.symbol, bar, closes.get(day))] : [];
  });
}
