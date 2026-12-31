// The figures that need a whole day's volume and range. One formula for a stored day and for today,
// once it's over: the days before it as sums, and then the day itself.
import type { Value } from "./measure-types.ts";
import type { Series } from "./measures.ts";
import { percentChange, RANGE_DAYS, trueRange } from "./series.ts";
import { hasVolume, shares } from "./volume.ts";

/** What the days up to `day` bring to the figures of the next one. */
export interface Before {
  day: string;
  close: number;
  /**
   * The mean volume of 50 days, and of the last 49 the volume, the dollars traded and the volume of rising and falling days; null with fewer days.
   * A day whose volume isn't known stays out: the mean is that of the others, and the sums are as much more as if it had been like them.
   */
  fifty: { average: number; volume: number; dollars: number; up: number; down: number } | null;
  /** The sum of the last 20 days' true ranges, in percent; null with fewer. */
  ranges: number | null;
}

export interface WholeDay { close: number; high: number; low: number; volume: number }

const AVERAGED = 50;

/** `last` is the latest day counted; null with none. */
export function daysBefore(s: Series, last: number): Before | null {
  if (last < 0) return null;
  return { day: s.time[last]!, close: s.close[last]!, fifty: fiftyDays(s, last), ranges: ranges(s, last) };
}

function fiftyDays(s: Series, last: number): Before["fifty"] {
  const oldest = last - AVERAGED + 1;
  if (oldest < 0) return null;
  let days = 0, total = 0, dollars = 0, up = 0, down = 0, average = 0;
  for (let i = last; i >= oldest; i--) {
    const close = s.close[i]!, before = s.close[i - 1]!, volume = shares(s.volume[i]!), isKnown = Number(hasVolume({ volume: s.volume[i]!, high: s.high[i]!, low: s.low[i]! }));
    if (i === oldest) average = (total + volume) / (days + isKnown);
    else {
      days += isKnown;
      total += volume;
      dollars += close * volume;
      if (close > before) up += volume;
      else if (close < before) down += volume;
    }
  }
  const more = (AVERAGED - 1) / days;
  return days ? { average, volume: total * more, dollars: dollars * more, up: up * more, down: down * more } : null;
}

function ranges(s: Series, last: number): number | null {
  if (last < RANGE_DAYS - 1) return null;
  let sum = 0;
  for (let i = last - RANGE_DAYS + 2; i <= last; i++) sum += trueRange(s.high[i]!, s.low[i]!, s.close[i - 1]!);
  // A stored close of 0 would make it infinite.
  return Number.isFinite(sum) ? sum : null;
}

/** The figures of a whole day. `split`: how many old shares make a new one, where that day began with a split. */
export function fullDayValues(before: Before | null, day: WholeDay, split = 1): Record<string, Value> {
  const { close, high, low, volume } = day;
  const closeBefore = before ? before.close * split : null;
  const range = before?.ranges == null ? null : before.ranges + trueRange(high, low, closeBefore!);
  return {
    volume: hasVolume(day) ? volume : null,
    ...overFifty(before?.fifty ?? null, day, closeBefore, split),
    closingRange: high > low ? (100 * (close - low)) / (high - low) : null,
    range: range !== null && Number.isFinite(range) ? range / RANGE_DAYS : null,
  };
}

function overFifty(fifty: Before["fifty"], day: WholeDay, before: number | null, split: number): Record<string, Value> {
  if (!fifty || before === null) return { volumeVsAverage: null, avgVolume: null, dollarVolume: null, upDownVolume: null };
  const { close } = day, volume = shares(day.volume), average = fifty.average / split, isKnown = hasVolume(day), days = isKnown ? AVERAGED : AVERAGED - 1;
  const up = fifty.up / split + (close > before ? volume : 0), down = fifty.down / split + (close < before ? volume : 0);
  return {
    // Against the days before it, so that a day of heavy trading isn't in what it is compared with.
    volumeVsAverage: average && isKnown ? percentChange(volume, average) : null,
    avgVolume: (fifty.volume / split + volume) / days,
    dollarVolume: (fifty.dollars + close * volume) / days,
    upDownVolume: down ? up / down : null,
  };
}
