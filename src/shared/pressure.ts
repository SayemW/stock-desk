import type { Bar } from "./types.ts";

/** A daily volume proxy. The previous close sets the direction of each of 50 sessions. */
export function volumePressure(bars: readonly Pick<Bar, "close" | "volume">[]) {
  if (bars.length < 51) return null;
  let total = 0, balance = 0;
  let previous = bars.at(-51)!.close;
  if (!Number.isFinite(previous) || previous <= 0) return null;
  for (const { close, volume } of bars.slice(-50)) {
    if (!Number.isFinite(close) || close <= 0 || !Number.isFinite(volume) || volume < 0) return null;
    balance += Math.sign(close - previous) * volume;
    total += volume;
    previous = close;
  }
  if (!total) return null;
  const percent = 100 * balance / total;
  const grade = percent >= 20 ? "A" : percent >= 5 ? "B" : percent <= -20 ? "E" : percent <= -5 ? "D" : "C";
  return { grade, percent };
}
