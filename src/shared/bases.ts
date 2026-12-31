// Finds bases (consolidations after an advance) in daily bars, and the breakouts from them.
// Each day is judged from the days before it, so the answer for a past day never depends on what
// came later. The thresholds are a first choice, not a standard.
import { newYork } from "./calendar.ts";
import type { Bar } from "./types.ts";
import { hasVolume, shares } from "./volume.ts";

export type BaseType = "flat base" | "cup with handle" | "cup" | "double bottom";

export interface Base {
  type: BaseType;
  /** The day of the high the base starts from. */
  start: string;
  /** The breakout day, or the last day of a base still forming. */
  end: string;
  /** The high at the start, and the lowest price in the base. */
  high: number;
  low: number;
  lowDay: string;
  /** The buy point: ten cents over the high that has to be passed. */
  pivot: number;
  /** Percent from the high down to the low. */
  depth: number;
  weeks: number;
  /** 1 for the first base of an advance; goes back to 1 after the low of the base before is undercut. */
  stage: number;
  status: "forming" | "broken out" | "failed";
  /** Volume of the breakout day against the average of the 50 days before; null if not known. */
  volumeRatio: number | null;
}

const WEEK = 5; // trading days
const LONGEST = 65 * WEEK;
const DEEPEST = 0.5;
const ADVANCE_DAYS = 26 * WEEK;
const ADVANCE = 1.3;
/** Volume on the breakout day, against average, that counts as heavy enough. */
export const BREAKOUT_VOLUME = 1.4;
/** Judged on the figure as shown, to one decimal, so that "1.4×" is never called light. */
export const isLight = (ratio: number) => Math.round(ratio * 10) / 10 < BREAKOUT_VOLUME;
/** How far under the buy point the loss is cut; a breakout that closes under this has failed. */
export const STOP = 0.08;

interface Shape {
  type: BaseType;
  /** The high to be passed. */
  over: number;
}

function lowest(bars: Bar[], from: number, to: number): number {
  let at = from;
  for (let i = from + 1; i <= to; i++) if (bars[i]!.low <= bars[at]!.low) at = i;
  return at;
}

function highest(bars: Bar[], from: number, to: number): number {
  let at = from;
  for (let i = from + 1; i <= to; i++) if (bars[i]!.high >= bars[at]!.high) at = i;
  return at;
}

/**
 * A cup whose right side has pulled back a little: the pullback's high is the one to pass. It stays
 * the one until a close clears it, so a day that only trades above it doesn't take the handle away.
 */
function handle(bars: Bar[], start: number, low: number, end: number): number | null {
  const top = bars[start]!.high;
  const middle = (top + bars[low]!.low) / 2;
  if (end - low < 3 * WEEK) return null;
  // A pause well short of the right side's highest price is part of the way up, not a handle.
  const near = bars[highest(bars, low + 1, end)]!.high * 0.98;
  let best: number | null = null;
  // The lowest low and highest close after the handle's top, gathered walking back from the end.
  let dip = Infinity, close = -Infinity;
  for (let right = end - 1; right >= end - 6 * WEEK && right - start >= 6 * WEEK && right - low >= 2 * WEEK; right--) {
    dip = Math.min(dip, bars[right + 1]!.low);
    close = Math.max(close, bars[right + 1]!.close);
    const peak = bars[right]!.high;
    if (end - right < WEEK || peak < near || peak > top || peak < top * 0.88 || close > cents(peak + 0.1)) continue;
    // The handle as a whole sits in the upper half of the cup.
    if ((peak + dip) / 2 < middle || (peak - dip) / peak > 0.12) continue;
    if (best === null || peak > best) best = peak;
  }
  return best;
}

/** Two lows, the second at or under the first: the high between them is the one to pass. */
function doubleBottom(bars: Bar[], start: number, second: number, end: number): number | null {
  if (second - start < 4 * WEEK || end - second < WEEK) return null;
  const first = lowest(bars, start + WEEK, second - 3 * WEEK);
  if (bars[first]!.low > bars[second]!.low * 1.08) return null;
  const middle = highest(bars, first, second);
  const peak = bars[middle]!.high;
  if (middle - first < WEEK || second - middle < WEEK) return null;
  return peak >= bars[first]!.low * 1.1 && peak <= bars[start]!.high * 0.97 ? peak : null;
}

/** What the days from the high at `start` to `end` make, if anything. */
function shape(bars: Bar[], start: number, end: number): Shape | null {
  const length = end - start + 1;
  if (length < 5 * WEEK) return null;
  const top = bars[start]!.high;
  const low = lowest(bars, start, end);
  const depth = (top - bars[low]!.low) / top;
  if (depth > DEEPEST) return null;
  if (length >= 7 * WEEK && depth >= 0.12) {
    const h = handle(bars, start, low, end);
    if (h !== null) return { type: "cup with handle", over: h };
    const d = depth <= 0.4 ? doubleBottom(bars, start, low, end) : null;
    if (d !== null) return { type: "double bottom", over: d };
  }
  if (depth <= 0.15) return { type: "flat base", over: top };
  // A cup takes time to turn: its low is neither at its start nor at its end.
  return length >= 7 * WEEK && low - start >= 2 * WEEK && end - low >= 3 * WEEK ? { type: "cup", over: top } : null;
}

function advanced(bars: Bar[], start: number): boolean {
  if (start < WEEK) return false;
  const before = bars[lowest(bars, Math.max(0, start - ADVANCE_DAYS), start - 1)]!.low;
  return bars[start]!.high >= before * ADVANCE;
}

const cents = (x: number) => Math.round(x * 100) / 100;
const buyPoint = (s: Shape) => cents(s.over + 0.1);

/** The base that hangs from the high at `start`; a breakout's own day is not part of it. */
function describe(bars: Bar[], [start, end]: [number, number], s: Shape, status: "forming" | "broken out", stage: number): Base {
  const low = bars[lowest(bars, start, status === "forming" ? end : end - 1)]!;
  const high = bars[start]!.high;
  return {
    type: s.type,
    start: bars[start]!.time,
    end: bars[end]!.time,
    high,
    low: low.low,
    lowDay: low.time,
    pivot: buyPoint(s),
    depth: ((high - low.low) / high) * 100,
    weeks: Math.round((end - start) / WEEK),
    stage,
    status,
    volumeRatio: null,
  };
}

/** From three in New York the next morning on Yahoo has all of a day's volume. */
const FINAL = 3 * 3_600_000;
const isFinal = (day: string, now: number) => newYork(now - FINAL).day > day;

/** Volume only grows through a day and its evening: heavy so far is heavy, but light so far says nothing. */
function breakoutVolume(bar: Bar, average: number | null, now: number): number | null {
  // A price that broke out was traded: a volume of 0 isn't known.
  const ratio = average ? shares(bar.volume) / average || null : null;
  return ratio !== null && isLight(ratio) && (bar.partial || !isFinal(bar.time, now)) ? null : ratio;
}

/** The high to measure from after day `i`, which broke out of nothing; `s` is what the days before it make. */
function nextStart(bars: Bar[], start: number, i: number, s: Shape | null): number {
  const bar = bars[i]!, top = bars[start]!.high;
  // A new high before there is a base, or a close over one that made none. A base stands until
  // its buy point is cleared, not just its high.
  if (bar.high > top && (i - start < 5 * WEEK || bar.close > (s ? cents(top + 0.1) : top))) return i;
  if (i - start > LONGEST || bar.low < top * (1 - DEEPEST)) return highest(bars, Math.max(start + 1, i - 5 * WEEK), i);
  return start;
}

/** Fails a breakout that the day closes too far under; true if the day undercuts the base. */
function test(base: Base, bar: Bar): boolean {
  if (base.status === "broken out" && bar.close < base.pivot * (1 - STOP)) base.status = "failed";
  return bar.low < base.low;
}

/** 1 for a day whose volume is known, else 0. */
const countOf = (bar: Bar | undefined) => Number(!!bar && hasVolume(bar));

/** All bases broken out of, oldest first, then the one forming now if there is one. */
export function findBases(bars: Bar[], now = Date.now()): Base[] {
  const found: Base[] = [];
  let start = 0; // the high the current base would hang from
  let stage = 0;
  let volume = 0, known = 0; // of the 50 days before the current one, and how many of them have a volume that is known

  for (const [i, bar] of bars.entries()) {
    const average = i >= 50 ? volume / known : null, gone = bars[i - 50];
    volume += shares(bar.volume) - shares(gone?.volume ?? 0);
    known += countOf(bar) - countOf(gone);

    const last = found.at(-1);
    if (last && test(last, bar)) stage = 0;
    if (i === 0) continue;

    const s = shape(bars, start, i - 1);
    if (s && bar.close > buyPoint(s) && advanced(bars, start)) {
      stage++;
      found.push({ ...describe(bars, [start, i], s, "broken out", stage), volumeRatio: breakoutVolume(bar, average, now) });
      start = i;
    } else start = nextStart(bars, start, i, s);
  }

  if (!bars.length) return found;
  const end = bars.length - 1;
  const s = shape(bars, start, end);
  if (s && advanced(bars, start)) found.push(describe(bars, [start, end], s, "forming", stage + 1));
  return found;
}

/** How many days after a breakout a base still counts as the current one. */
const FRESH = 40;

/** The base that can still be acted on: forming, or broken out of lately and holding. */
export function currentBase(bases: Base[], daily: Bar[]): Base | undefined {
  const base = bases.at(-1);
  if (!base || base.status === "failed") return undefined;
  if (base.status === "forming") return base;
  return daily.slice(-FRESH).some((b) => b.time === base.end) ? base : undefined;
}
