// A day in the middle that Yahoo lists without a price, as it did for every stock with 22 December 2026 a day later.
// By the hour it still has such a day, so the day is put together from that.
import { newYork } from "./calendar.ts";
import type { IntradayBar } from "./intraday.ts";
import type { Bar, History } from "./types.ts";
import { dayIn, type ChartAnswer } from "./yahoo-chart.ts";

/** So many days back it's looked for: the hours that are asked for reach a month. */
const LOOKED_AT = 10;
/** Days that both have, to see by how much they differ. Fewer can't show that they are on the same shares. */
const COMMON = 3;
/** So far apart, as a part, may the day's range be by the hour and still be the same prices. */
const CLOSE = 0.005;

/** The last days listed without a price, but for the very latest, which can be to come and is asked for by itself (`emptyDay`). */
export function lostDays(answer: ChartAnswer, all: History): string[] {
  const result = answer.chart.result?.[0], had = new Set(all.bars.map((b) => b.time)), first = all.bars[0]?.time;
  if (!result?.timestamp || first === undefined) return [];
  const listed = result.timestamp.slice(-LOOKED_AT - 1, -1).map(dayIn(result));
  return [...new Set(listed)].filter((day) => day > first && !had.has(day));
}

/** `all` with these days in their places. */
export function withDays(all: History, days: readonly Bar[]): History {
  return days.length ? { ...all, bars: [...all.bars, ...days].sort((a, b) => a.time.localeCompare(b.time)) } : all;
}

const middle = (found: number[]) => found.toSorted((a, b) => a - b)[found.length >> 1]!;

/**
 * An index has no volume on such a day, which is 0 for "not known": whether it fell on more than the day before is
 * what counts there, and that an estimate can't tell. What was stored for one can be half of it, too.
 */
const volumeOf = (symbol: string, volume: number) => (symbol.startsWith("^") ? 0 : volume);

/** Whether both have the same close on the last day before this one. */
function sameBefore(day: string, had: ReadonlyMap<string, Bar>, now: readonly Bar[]): boolean {
  const before = now.findLast((b) => b.time < day), known = before && had.get(before.time);
  return !!known && !known.partial && Math.abs(before.close / known.close - 1) <= 1e-3;
}

/** Those of the lost days that were stored whole, where the day before each has the same close in both: no split lies between. */
export function storedDays(all: History, lost: readonly string[], stored: readonly Bar[]): Bar[] {
  const had = new Map(stored.map((b) => [b.time, b]));
  return lost.flatMap((day) => {
    const bar = had.get(day);
    return bar && !bar.partial && sameBefore(day, had, all.bars) ? [{ ...bar, volume: volumeOf(all.symbol, bar.volume) }] : [];
  });
}

function wholeDays(hours: readonly IntradayBar[]): Map<string, Bar> {
  const days = new Map<string, Bar>();
  for (const { at, open, high, low, close, volume } of hours) {
    const time = newYork(at * 1000).day, day = days.get(time);
    if (!day) days.set(time, { time, open, high, low, close, volume });
    else Object.assign(day, { high: Math.max(day.high, high), low: Math.min(day.low, low), close, volume: day.volume + volume });
  }
  return days;
}

/**
 * `bar` with the close that Yahoo names for its day, where that can be right: no split is as small as a tenth. The hours
 * lack the closing auction, so it may lie outside their range. For some indexes Yahoo has named another day's.
 */
function withClose(symbol: string, bar: Bar, named: number | undefined): Bar {
  if (named === undefined || Math.abs(named / bar.close - 1) > (symbol.startsWith("^") ? 1e-3 : 0.1)) return bar;
  return { ...bar, high: Math.max(bar.high, named), low: Math.min(bar.low, named), close: named };
}

/**
 * The lost days by their hours. Open, high and low are the day's own. The close is the one in `closes`,
 * by day, or else the last hour's. The volume lacks the auctions, so it's an estimate: as much more as on the
 * stock's other days, or a usual day's where the hours have none. No day where the hours are on other shares than the days.
 */
export function fromHours(all: History, lost: readonly string[], hours: readonly IntradayBar[], closes: ReadonlyMap<string, number>): Bar[] {
  const made = wholeDays(hours), both = all.bars.flatMap((bar) => {
    const same = bar.partial ? undefined : made.get(bar.time);
    return same && bar.high > 0 ? [{ prices: same.high / bar.high, volume: bar.volume, more: bar.volume / same.volume }] : [];
  }).slice(-LOOKED_AT);
  if (both.length < COMMON || Math.abs(middle(both.map((b) => b.prices)) - 1) > CLOSE) return [];
  const usual = middle(both.map((b) => b.volume)), more = middle(both.map((b) => b.more));
  return lost.flatMap((day) => {
    const bar = made.get(day);
    if (!bar) return [];
    const volume = bar.volume > 0 && Number.isFinite(more) ? Math.round(bar.volume * more) : usual;
    return [{ ...withClose(all.symbol, bar, closes.get(day)), volume: volumeOf(all.symbol, volume) }];
  });
}
