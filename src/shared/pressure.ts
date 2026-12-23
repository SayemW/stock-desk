// Buying against selling, from daily bars.
import { pressureLetter, pressureScore } from "./formulas.ts";
import { hasVolume } from "./volume.ts";
import type { Bar } from "./types.ts";

/** About ten weeks: with fewer days there is no letter. */
export const SESSIONS = 50;

type PressureBar = Pick<Bar, "high" | "low" | "close" | "volume">;

const valid = (b: PressureBar) =>
  [b.high, b.low, b.close, b.volume].every(Number.isFinite) && b.close > 0 && b.high >= b.low && b.volume >= 0;

/** From all the full days there are, oldest first: about 500 are wanted. A day with an impossible price is left out, and one whose volume isn't known. */
export function volumePressure(bars: readonly PressureBar[]) {
  const days = bars.filter(valid);
  if (days.length < SESSIONS + 1 || !days.slice(-SESSIONS).some((b) => b.volume)) return null;
  const score = pressureScore(days.slice(1).map((day, i) => ({ ...day, before: days[i]!.close })).filter(hasVolume));
  return score === null ? null : { grade: pressureLetter(score, days.length), score };
}
