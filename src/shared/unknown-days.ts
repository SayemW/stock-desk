// Falls of an index whose volume can't tell whether they were heavy selling. Apart from market.ts, as only the Market
// panel needs it, which isn't part of the first visit.
import { isHalfDay } from "./calendar.ts";
import { falls, isKnown } from "./market.ts";
import type { Bar } from "./types.ts";

/** Sessions that say what volume is usual, and the share of it below which a day's isn't whole yet. */
const USUAL = 20, WHOLE = 0.6;

/** In the evening Yahoo may give an index about half of the newest day's volume, and the rest by the next day. */
function isHalfGiven(bars: readonly Bar[], [day, before]: [Bar, Bar]): boolean {
  if (day !== bars.at(-1) || day.volume > before.volume || isHalfDay(day.time)) return false;
  const usual = bars.slice(-1 - USUAL, -1).map((b) => b.volume).sort((a, b) => a - b);
  return day.volume < WHOLE * usual[Math.floor(usual.length / 2)]!;
}

/** The falls whose volume can't tell whether they were heavy selling, oldest first. Not the day still traded. */
export const unknownDays = (bars: readonly Bar[]): string[] =>
  falls(bars).filter((fall) => !fall[0].partial && (!isKnown(fall) || isHalfGiven(bars, fall))).map(([day]) => day.time);
