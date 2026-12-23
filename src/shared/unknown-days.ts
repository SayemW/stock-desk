// Falls of an index whose volume can't tell whether they were heavy selling. Apart from market.ts, as only the Market
// panel needs it, which isn't part of the first visit.
import { isHalfDay } from "./calendar.ts";
import { falls, isKnown, SESSIONS } from "./market.ts";
import type { Bar } from "./types.ts";

/** Sessions that say what volume is usual, and the share of it below which a day's isn't whole yet. */
const USUAL = 20, WHOLE = 0.6;

/** Whether a day has far less volume than usual. In two years of the S&P 500 only short days had, and the one after Christmas. */
function isShort(bars: readonly Bar[], i: number): boolean {
  const { time, volume } = bars[i]!;
  if (isHalfDay(time)) return false;
  const usual = bars.slice(Math.max(0, i - USUAL), i).map((b) => b.volume).filter((v) => v > 0).sort((a, b) => a - b);
  return volume < WHOLE * usual[Math.floor(usual.length / 2)]!;
}

/** In the evening Yahoo may give an index about half of the newest day's volume, and the rest by the next day. */
const isHalfGiven = (bars: readonly Bar[], [day, before]: [Bar, Bar]): boolean =>
  day === bars.at(-1) && day.volume <= before.volume && isShort(bars, bars.length - 1);

/**
 * An index's days, where the volume of one that Yahoo has given only a part of is 0, for "not known" (see volume.ts). So
 * it passes neither for a quiet day nor makes the next one look heavy. Only days that still count for heavy selling.
 */
export const withoutPartVolumes = (bars: readonly Bar[]): Bar[] =>
  bars.map((bar, i) => (i >= bars.length - SESSIONS && !bar.partial && isShort(bars, i) ? { ...bar, volume: 0 } : bar));

/** The falls whose volume can't tell whether they were heavy selling, oldest first. Not the day still traded. */
export const unknownDays = (bars: readonly Bar[]): string[] =>
  falls(bars).filter((fall) => !fall[0].partial && (!isKnown(fall) || isHalfGiven(bars, fall))).map(([day]) => day.time);
