import type { Bar } from "./types.ts";

/** About 13 weeks. */
export const SESSIONS = 65;
/**
 * A day's volume counts up to this many times the median day's, so that one day can't decide the
 * grade: with 65 sessions no day can be more than 2 in 34 of the weight. The median, because a huge
 * day would raise an average and so its own limit.
 */
const MOST = 2;

const clamp = (x: number) => Math.max(-1, Math.min(1, x));

/**
 * Buying against selling, from daily bars. Each day scores from -1 to +1: half for where the close
 * sits between the low and the high, half for how far it moved from the day before, against twice
 * the stock's own typical daily move. The days are averaged by their volume.
 */
export function volumePressure(bars: readonly Pick<Bar, "high" | "low" | "close" | "volume">[]) {
  if (bars.length < SESSIONS + 1) return null;
  const days = bars.slice(-SESSIONS - 1);
  const valid = days.every((b) =>
    [b.high, b.low, b.close, b.volume].every(Number.isFinite) && b.close > 0 && b.high >= b.low && b.volume >= 0);
  if (!valid) return null;
  const moves = days.slice(1).map((b, i) => b.close / days[i]!.close - 1);
  const typical = moves.reduce((sum, m) => sum + Math.abs(m), 0) / SESSIONS;
  const most = MOST * days.slice(1).map((b) => b.volume).sort((a, b) => a - b)[SESSIONS >> 1]!;
  let total = 0, balance = 0;
  days.slice(1).forEach(({ high, low, close, volume }, i) => {
    const place = high > low ? clamp((2 * close - high - low) / (high - low)) : 0;
    const size = typical ? clamp(moves[i]! / (2 * typical)) : 0;
    const weight = Math.min(volume, most);
    balance += weight * (place + size) / 2;
    total += weight;
  });
  if (!total) return null;
  const percent = 100 * balance / total;
  const grade = percent >= 8 ? "A" : percent >= 3 ? "B" : percent <= -8 ? "E" : percent <= -3 ? "D" : "C";
  return { grade, percent };
}
