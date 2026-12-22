// Buying against selling, from daily bars.
import { pressureLetter, pressureScore } from "./formulas.ts";
import type { Bar } from "./types.ts";

/** About 13 weeks. */
export const SESSIONS = 65;

type PressureBar = Pick<Bar, "high" | "low" | "close" | "volume">;

const valid = (b: PressureBar) =>
  [b.high, b.low, b.close, b.volume].every(Number.isFinite) && b.close > 0 && b.high >= b.low && b.volume >= 0;

export function volumePressure(bars: readonly PressureBar[]) {
  if (bars.length < SESSIONS + 1) return null;
  const days = bars.slice(-SESSIONS - 1);
  if (!days.every(valid)) return null;
  const percent = pressureScore(days.slice(1).map(({ high, low, close, volume }, i) =>
    ({ high, low, close, volume, move: close / days[i]!.close - 1 })));
  return percent === null ? null : { grade: pressureLetter(percent), percent };
}
