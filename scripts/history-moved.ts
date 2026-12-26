// How far a day's volumes moved at Yahoo from one evening of the kept history to a later one. In counts and percent only: a public log may have it.
import { together, type Piece } from "./history-form.ts";
import type { RawBar } from "../src/shared/kept.ts";
import { hasVolume } from "../src/shared/volume.ts";

/** Of each stock its bar of one day. */
export type DayBars = ReadonlyMap<string, RawBar>;

/** `day` as each of its evenings had it, the oldest first. One after the other, as each holds every stock's prices for that moment. */
export function* daysOf(evenings: readonly { made: string; day: string }[], rows: readonly Piece[], day: string): Generator<{ made: string; day: string; bars: DayBars }> {
  for (const [i, one] of evenings.entries()) {
    if (one.day !== day) continue;
    const bars = new Map<string, RawBar>();
    for (const [symbol, stock] of together(evenings.slice(0, i + 1), rows)!.stocks) if (stock.bars.at(-1)?.time === day) bars.set(symbol, stock.bars.at(-1)!);
    yield { ...one, bars };
  }
}

/** Yahoo's final volumes are nearly all whole hundreds, and its early ones only by chance. */
const isWhole = ({ volume }: RawBar) => volume % 100 === 0;
const OVER = [0.01, 0.05, 0.1, 0.25], OVER_CLOSE = [0.001, 0.01, 0.05];
/** The most that a rounding to whole hundreds, or to whole cents, can change; with a little for the way numbers are stored. */
const HUNDREDS = 50, CENT = 0.00501;
const percent = (part: number) => `${(100 * part).toFixed(2)}%`;
/** Of numbers in order, the one that `part` of them don't exceed. */
const at = (sorted: readonly number[], part: number) => sorted[Math.max(0, Math.ceil(part * sorted.length) - 1)] ?? 0;

const howFar = (sorted: readonly number[], over: readonly number[]) =>
  `By how much: ${percent(at(sorted, 0.5))} in the middle, over ${percent(at(sorted, 0.9))} for one in ten, ${percent(sorted.at(-1) ?? 0)} at most; ${over.map((part) => `${sorted.filter((x) => x > part).length} by over ${100 * part}%`).join(", ")}`;

export function moved(before: DayBars, after: DayBars): string[] {
  const both = [...before].flatMap(([symbol, a]) => (after.has(symbol) ? [[a, after.get(symbol)!] as const] : []));
  // A day on which nobody traded has a volume of 0, which says nothing here.
  const traded = both.filter(([a, b]) => hasVolume(a) && hasVolume(b) && a.volume > 0 && b.volume > 0);
  const by = traded.map(([a, b]) => b.volume / a.volume - 1), far = by.map(Math.abs).sort((x, y) => x - y);
  const differ = (key: "high" | "low") => both.filter(([a, b]) => a[key] !== b[key]).length;
  const closes = both.filter(([a, b]) => a.close !== b.close).map(([a, b]) => ({ part: Math.abs(b.close / a.close - 1), apart: Math.abs(b.close - a.close) }));
  const said = (part: (bars: readonly [RawBar, RawBar]) => RawBar) => `${traded.filter((bars) => isWhole(part(bars))).length} of ${traded.length}`;
  return [
    `${before.size} stocks have the day, ${after.size} in the last one, ${both.length} in both`,
    `Whole hundreds: ${said(([a]) => a)}, in the last one ${said(([, b]) => b)}`,
    `Volumes: ${by.filter((x) => x > 0).length} grew, ${by.filter((x) => x < 0).length} fell (${traded.filter(([a, b]) => b.volume < a.volume && a.volume - b.volume <= HUNDREDS).length} of them by 50 shares or less), ${by.filter((x) => x === 0).length} are the same`,
    howFar(far, OVER),
    `Other highs: ${differ("high")}, other lows: ${differ("low")}`,
    `Other closes: ${closes.length}, ${closes.filter(({ apart }) => apart <= CENT).length} of them by half a cent or less`,
    ...(closes.length ? [howFar(closes.map(({ part }) => part).sort((x, y) => x - y), OVER_CLOSE)] : []),
  ];
}
