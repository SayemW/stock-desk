// Yahoo sometimes serves old prices on the wrong share count: a split applied to part of the days,
// twice, or not at all. This finds where, and puts the older days on today's count.
import type { Bar, Split } from "./types.ts";
import { wholeShares } from "./volume.ts";

/** Sessions around a split's listed day within which the count may really have changed. */
const NEAR = 3;
/** Days between two listings of one split. */
const TWICE = 14;
/** Smaller than this and a missed split looks like any day's move. */
const SMALLEST = Math.log(1.9);
/** A fit this close is no chance, whatever the volume. */
const EXACT = 0.05;
/** Without a listed split, only a rise this large can be a change of the count. */
const UNLISTED = Math.log(5);
/** Sessions of volume compared on either side. */
const WEEK = 5;
/** How far back an unexplained jump cuts the history off: what ratings and screens look at. */
const RECENT = 505;

export interface Repaired {
  bars: Bar[];
  splits: Split[];
  /** What was done, for the log; empty for nearly every stock. */
  notes: string[];
}

const round = (x: number) => Math.round(x * 10_000) / 10_000;

/** The logarithms of the jump into day `i`, to its open and to its close. */
function jumps(bars: readonly Bar[], i: number): [number, number] {
  const before = bars[i - 1]!.close;
  return [Math.log(bars[i]!.open / before), Math.log(bars[i]!.close / before)];
}

/** The days before `i` with prices times `factor`. */
function rescale(bars: Bar[], i: number, factor: number): Bar[] {
  return bars.map((b, at) => at >= i ? b : {
    ...b, open: round(b.open * factor), high: round(b.high * factor), low: round(b.low * factor), close: round(b.close * factor),
    volume: wholeShares(b.volume / factor),
  });
}

/** Where a split may have been put in the data: about its day, or at the start of its year. */
function seams(bars: readonly Bar[], { date }: Split): number[] {
  const at = bars.findIndex((b) => b.time >= date);
  // Before the first day kept there is nothing to compare.
  if (at < 1) return [];
  const about = Array.from({ length: 2 * NEAR + 1 }, (_, i) => at - NEAR + i);
  const year = bars.findIndex((b) => b.time >= date.slice(0, 4));
  return [...new Set([...about, year])].filter((i) => i > 0 && i < bars.length);
}

export const median = (values: number[]) => values.sort((a, b) => a - b)[values.length >> 1] ?? 0;
const traded = (bars: readonly Bar[]) => median(bars.map((b) => b.volume).filter((v) => v > 0));

/** The logarithm of the change in volume from the week before day `i` to the week from it on. */
function volumeChange(bars: readonly Bar[], i: number): number {
  const before = traded(bars.slice(Math.max(0, i - WEEK), i)), after = traded(bars.slice(i, i + WEEK));
  return before && after ? Math.log(after / before) : 0;
}

/** Volume goes the other way when the count changes; with a real spike it soars. */
const againstVolume = (jump: number, volume: number) => jump > 0 && volume > jump / 2;

/** The day whose jump is that of `factor`; -1 if none comes close enough. */
function seamOf(bars: readonly Bar[], split: Split, factor: number): number {
  const wanted = Math.log(factor);
  // A small split's jump is within what a stock can do in a day, so it has to fit well.
  const small = Math.abs(wanted) < Math.log(4);
  const room = small ? 0.1 : Math.min(0.5, Math.abs(wanted) / 4);
  let best = -1, least = room;
  for (const i of seams(bars, split)) {
    const off = Math.min(...jumps(bars, i).map((j) => Math.abs(j - wanted)));
    // Even better at the start of the year, far from the split's own day.
    const far = (bars[i + NEAR]?.time ?? split.date) < split.date;
    if (off < (small && far ? Math.min(least, EXACT) : least) && (off < EXACT || !againstVolume(wanted, volumeChange(bars, i)))) [best, least] = [i, off];
  }
  return best;
}

/** The day without trades that only repeats the price before it times the ratio; -1 if there is none. */
function placeholder(bars: readonly Bar[], split: Split): number {
  return seams(bars, split).find((i) => bars[i]!.volume === 0 && Math.abs(jumps(bars, i)[1] - Math.log(split.ratio)) < 0.01) ?? -1;
}

/** One split's days put right; the same `bars` where nothing is wrong. */
function repairOne(bars: Bar[], split: Split, listedTwice: boolean): Bar[] {
  const { ratio } = split;
  if (Math.abs(Math.log(ratio)) < SMALLEST) return bars;
  const stand = placeholder(bars, split);
  if (stand > 0) {
    const next = bars[stand + 1];
    const across = next ? Math.abs(Math.log(next.open / bars[stand - 1]!.close)) : 0;
    const from = next ? Math.abs(Math.log(next.open / bars[stand]!.close)) : Infinity;
    // Either that day alone is off, or all the days before it are.
    return across < from ? bars.filter((_, i) => i !== stand) : rescale(bars, stand, ratio);
  }
  const missed = seamOf(bars, split, 1 / ratio);
  if (missed > 0) return rescale(bars, missed, 1 / ratio);
  const doubled = listedTwice ? seamOf(bars, split, ratio) : -1;
  return doubled > 0 ? rescale(bars, doubled, ratio) : bars;
}

/**
 * The last recent day on which the price rises as at a reverse split that isn't listed; -1 if there
 * is none. Volume falls with the count, where a real rise comes with more. The other way round can't
 * be told: a crash brings volume just as a split would. A day still trading isn't judged, as its
 * volume isn't a day's yet.
 */
function unlisted(bars: readonly Bar[]): number {
  for (let i = bars.length - (bars.at(-1)?.partial ? 2 : 1); i > Math.max(0, bars.length - RECENT); i--) {
    const rise = jumps(bars, i)[0];
    if (rise > UNLISTED && volumeChange(bars, i) < -rise / 3) return i;
  }
  return -1;
}

export function repairSplits(bars: Bar[], splits: Split[]): Repaired {
  const notes: string[] = [];
  const listed: Split[] = [];
  for (const split of [...splits].reverse()) {
    const later = listed.at(-1);
    const again = !!later && later.ratio === split.ratio && Date.parse(later.date) - Date.parse(split.date) <= TWICE * 86_400_000;
    const next = repairOne(bars, split, again);
    if (next !== bars) notes.push(`${split.date} split of ${round(split.ratio)}`);
    if (next !== bars && again) listed.pop();
    bars = next;
    listed.push(split);
  }
  const cut = unlisted(bars);
  if (cut > 0) {
    // The ratio isn't known, and a guess would make up prices.
    notes.push(`left out what came before ${bars[cut]!.time}`);
    bars = bars.slice(cut);
  }
  return { bars, splits: listed.reverse(), notes };
}
