// Buying against selling, from daily bars.
import { pressureLetter, pressureScore } from "./formulas.ts";
import type { Bar } from "./types.ts";

/** About ten weeks. */
export const SESSIONS = 50;

type PressureBar = Pick<Bar, "high" | "low" | "close" | "volume">;

const valid = (b: PressureBar) =>
  [b.high, b.low, b.close, b.volume].every(Number.isFinite) && b.close > 0 && b.high >= b.low && b.volume >= 0;

export function volumePressure(bars: readonly PressureBar[]) {
  if (bars.length < SESSIONS + 1) return null;
  const days = bars.slice(-SESSIONS - 1);
  if (!days.every(valid)) return null;
  const score = pressureScore(days.slice(1).map((day, i) => ({ ...day, before: days[i]!.close })));
  return score === null ? null : { grade: pressureLetter(score), score };
}
