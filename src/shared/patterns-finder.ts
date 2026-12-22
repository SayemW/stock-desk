// Finds bases in daily bars: rests after an advance, and the day the price leaves them upward.
// Each day is judged only from the days before it, so an answer for the past never changes later.
// The rules and how well they agree are in PATTERNS.md.
import type { Bar } from "./types.ts";

export type BaseType = "cup with handle" | "cup" | "double bottom" | "flat base" | "consolidation" | "ipo base";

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
  /** The buy point: the high that has to be passed, with nothing added. */
  pivot: number;
  /** Percent from the high down to the low. */
  depth: number;
  /** Percent from the handle's high down to its low; null without a handle. */
  handleDepth: number | null;
  /** Trading days from the day after the high, the breakout day not counted. */
  days: number;
  /** 1 for the first base of an advance, and one more for each that starts 20% higher. */
  stage: number;
  /** Bases since the last whole stage: 0 for none, 1 is written (a), 2 (b). */
  step: number;
  /** All bases since the count last began again. */
  count: number;
  /** Percent from the buy point of the base before to this one; null for the first. */
  gain: number | null;
  status: "forming" | "broken out";
}

/** A base can start at the highest price of this many days, or since the last breakout. */
const PEAK_DAYS = 65;
const LONGEST = 325;
const DEEPEST = 0.5;
/** The high at the start stands this much over the lowest price of the half year before. */
const RISE = 1.08;
const RISE_DAYS = 130;
/** The first days of a new listing swing too much to start a base from. */
const SETTLE_DAYS = 10;

/** A move of this share of the base's range is a turn; a cup has one turn up, a loose base more. */
const TURN = 0.55;
const CUP = { least: 30, most: 190, depth: 0.1 };
const HANDLE = { base: 34, least: 6, most: 42, depth: 0.24, baseDepth: 0.05, high: 0.6, middle: 0.5, turn: 0.6 };
const DOUBLE = { least: 25, leg: 5, peak: 0.7, rise: 0.6, under: 0.1, below: 0.99 };
const FLAT = { least: 27, depth: 0.155 };
const LOOSE_DAYS = 36;
const LISTED = { least: 15, start: 25 };
/** A cup or a loose base counts as forming once the price is back up by this share of its range. */
const RECOVERED = 0.4;
/** A base that starts this far over the last buy point begins the next stage. */
const STAGE = 1.2;
/** Prices count as passed when they are a whole cent higher. */
const CENT = 0.0099;

interface Shape {
  type: BaseType;
  over: number;
  low: number;
  handleDepth: number | null;
}

/** The days a shape is judged on, with its high, its low and the range between them. */
interface Span {
  bars: Bar[];
  start: number;
  end: number;
  high: number;
  low: number;
  bottom: number;
  range: number;
}

function lowest(bars: Bar[], from: number, to: number): number {
  let at = from;
  for (let i = from + 1; i <= to; i++) if (bars[i]!.low < bars[at]!.low) at = i;
  return at;
}

function highest(bars: Bar[], from: number, to: number): number {
  let at = from;
  for (let i = from + 1; i <= to; i++) if (bars[i]!.high > bars[at]!.high) at = i;
  return at;
}

/** True if the days up to `to` go down and come up once, without another large swing. */
function isRound({ bars, start, bottom, range }: Span, to: number, size: number): boolean {
  let down = true, far = 1, turns = 0;
  for (let i = start; i <= to; i++) {
    const high = (bars[i]!.high - bottom) / range, low = (bars[i]!.low - bottom) / range;
    if (down ? low < far : high > far) far = down ? low : high;
    else if (down ? high > far + size : low < far - size) {
      down = !down;
      far = down ? low : high;
      turns++;
    }
  }
  return turns <= 1;
}

/** The right side's highest price, if it has rested under it for long enough, and in the upper half. */
function handle(span: Span): Shape | null {
  const { bars, start, end, high, low, bottom, range } = span;
  if (end - start + 1 < HANDLE.base || range / high < HANDLE.baseDepth || low >= end) return null;
  const top = highest(bars, low + 1, end), peak = bars[top]!.high, rest = end - top + 1;
  if (rest < HANDLE.least || rest > HANDLE.most || top <= low + 2 || peak >= high) return null;
  if ((peak - bottom) / range < HANDLE.high || !isRound(span, top, HANDLE.turn)) return null;
  const dip = bars[lowest(bars, top + 1, end)]!.low, depth = (peak - dip) / peak;
  if (((peak + dip) / 2 - bottom) / range < HANDLE.middle || depth > HANDLE.depth) return null;
  return { type: "cup with handle", over: peak, low, handleDepth: depth };
}

/** Two lows, the second a little under the first: the peak between them is the one to pass. */
function doubleBottom({ bars, start, end, high, low, bottom, range }: Span): Shape | null {
  if (end - start + 1 < DOUBLE.least) return null;
  let over = 0;
  for (let m = start + DOUBLE.leg + 1; m < end - 2; m++) {
    const peak = bars[m]!.high;
    if (peak > high * DOUBLE.below || (peak - bottom) / range < DOUBLE.peak) continue;
    const first = lowest(bars, start + 1, m - 1), one = bars[first]!.low;
    const second = lowest(bars, m + 1, end), two = bars[second]!.low;
    if ((peak - one) / range < DOUBLE.rise || m - first < DOUBLE.leg || first - start < 3) continue;
    if (two > one || two < one * (1 - DOUBLE.under) || second === end) continue;
    if (peak >= bars[highest(bars, first, end)]!.high) over = Math.max(over, peak);
  }
  return over ? { type: "double bottom", over, low, handleDepth: null } : null;
}

/** A base whose buy point is the high it started from. */
function plain(span: Span, listed: boolean): BaseType | null {
  const { bars, start, end, high, low, bottom, range } = span;
  const days = end - start + 1, depth = range / high;
  const back = (bars[highest(bars, low, end)]!.high - bottom) / range;
  const cup = days >= CUP.least && days <= CUP.most && depth > CUP.depth && low - start >= 2 && back >= 0.5;
  if (cup && isRound(span, end, TURN)) return "cup";
  if (depth <= FLAT.depth && days >= FLAT.least) return "flat base";
  if (days >= LOOSE_DAYS) return "consolidation";
  return listed && start < LISTED.start && days < LISTED.start ? "ipo base" : null;
}

/** What the days from the high at `start` to `end` make, if anything. */
function shape(bars: Bar[], start: number, end: number, listed: boolean): Shape | null {
  if (end - start + 1 < LISTED.least) return null;
  const low = lowest(bars, start, end), high = bars[start]!.high, bottom = bars[low]!.low, range = high - bottom;
  if (range <= 0 || range / high > DEEPEST) return null;
  const span = { bars, start, end, high, low, bottom, range };
  const special = handle(span) ?? doubleBottom(span);
  if (special) return special;
  const type = plain(span, listed);
  return type && { type, over: high, low, handleDepth: null };
}

const risen = (bars: Bar[], i: number) => bars[i]!.high >= bars[lowest(bars, Math.max(0, i - RISE_DAYS), i)]!.low * RISE;

/** `lowSince` is the lowest price since the breakout from `last`. */
function counted(last: Base | undefined, high: number, lowSince: number) {
  if (!last || lowSince < last.low) return { stage: 1, step: 0, count: 1 };
  if (high >= last.pivot * STAGE) return { stage: last.stage + 1, step: 0, count: last.count + 1 };
  return { stage: last.stage, step: last.step + 1, count: last.count + 1 };
}

interface Found {
  start: number;
  shape: Shape;
}

function describe(bars: Bar[], { start, shape: s }: Found, end: number, last: Base | undefined, lowSince: number, status: Base["status"]): Base {
  const high = bars[start]!.high, low = bars[s.low]!;
  return {
    type: s.type, start: bars[start]!.time, end: bars[end]!.time, high, low: low.low, lowDay: low.time, pivot: s.over,
    depth: ((high - low.low) / high) * 100,
    handleDepth: s.handleDepth === null ? null : s.handleDepth * 100,
    days: end - start - (status === "forming" ? 0 : 1),
    ...counted(last, high, Math.min(lowSince, low.low)),
    gain: last ? (s.over / last.pivot - 1) * 100 : null,
    status,
  };
}

/** Of two bases the one with the lower buy point; at the same buy point and type, the shorter. */
function better(a: Found, b: Found | null): boolean {
  if (!b || a.shape.over < b.shape.over - CENT / 2) return true;
  return Math.abs(a.shape.over - b.shape.over) <= CENT / 2 && a.shape.type === b.shape.type;
}

function breakout(bars: Bar[], starts: number[], i: number, listed: boolean): Found | null {
  let out: Found | null = null;
  for (const start of starts) {
    const s = shape(bars, start, i - 1, listed);
    if (s && bars[i]!.high > s.over + CENT && risen(bars, start) && better({ start, shape: s }, out)) out = { start, shape: s };
  }
  return out;
}

function forming(bars: Bar[], starts: number[], listed: boolean): Found | null {
  const end = bars.length - 1;
  let now: Found | null = null;
  for (const start of starts) {
    const s = risen(bars, start) ? shape(bars, start, end, listed) : null;
    if (!s) continue;
    const bottom = bars[s.low]!.low, back = (bars[end]!.close - bottom) / (bars[start]!.high - bottom);
    if (s.type !== "flat base" && s.type !== "cup with handle" && back < RECOVERED) continue;
    if (!now || s.over < now.shape.over) now = { start, shape: s };
  }
  return now;
}

/** True if a base can start at day `i`; `last` is the day of the last breakout, 0 for none. */
function isPeak(bars: Bar[], i: number, last: number, listed: boolean): boolean {
  if (listed && i < SETTLE_DAYS) return false;
  const from = Math.max(listed ? SETTLE_DAYS : 0, i - PEAK_DAYS, last);
  return bars[highest(bars, from, i)]!.high <= bars[i]!.high;
}

/**
 * All bases broken out of, oldest first, then the one forming now if there is one. `listed` says
 * that the bars begin with the stock's first day of trading.
 */
export function findBases(bars: Bar[], listed = false): Base[] {
  const found: Base[] = [];
  let starts: number[] = [], last = 0, lowSince = Infinity;
  for (let i = 1; i < bars.length; i++) {
    const bar = bars[i]!, out = breakout(bars, starts, i, listed);
    if (out) {
      found.push(describe(bars, out, i, found.at(-1), lowSince, "broken out"));
      starts = [i];
      last = i;
      lowSince = Infinity;
      continue;
    }
    lowSince = Math.min(lowSince, bar.low);
    starts = starts.filter((s) => bars[s]!.high >= bar.high && i - s <= LONGEST && bar.low >= bars[s]!.high * (1 - DEEPEST));
    if (isPeak(bars, i, last, listed)) starts.push(i);
  }
  const now = forming(bars, starts, listed);
  if (now) found.push(describe(bars, now, bars.length - 1, found.at(-1), lowSince, "forming"));
  return found;
}
