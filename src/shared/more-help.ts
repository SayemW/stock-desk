// What the chart's further indicators are worked out with.
import { atr, ema, smoothed } from "./indicators.ts";
import { sma } from "./series.ts";
import type { Bar } from "./types.ts";

export type Values = (number | null)[];
/** One line of an indicator. `name` where it has more than one. */
export interface NamedLine { name: string; values: Values; as: "main" | "side" | "columns" | "dots" }
/** `days`: the day of each bar. */
export type Lines = (bars: readonly Bar[], values: readonly number[], days: readonly string[]) => NamedLine[];

export const closes = (bars: readonly Bar[]) => bars.map((b) => b.close);
export const map = (values: Values, of: (value: number, at: number) => number | null | undefined): Values => values.map((v, i) => (v === null ? null : (of(v, i) ?? null)));
export const less = (a: Values, b: Values): Values => map(a, (v, i) => (b[i] == null ? null : v - b[i]));
/** Averages of averages: `sma` for values that begin late. */
export const mean = (values: Values, over: number): Values => {
  const from = values.findIndex((v) => v !== null);
  return from < 0 ? values : [...values.slice(0, from), ...sma(values.slice(from) as number[], over)];
};

/** `of` the last `n` at each place, from the first that has so many. */
export const windows = <T>(items: readonly T[], n: number, of: (last: T[], at: number) => number | null): Values =>
  items.map((_, i) => (i < n - 1 ? null : of(items.slice(i - n + 1, i + 1), i)));

interface Calculation<I, R> { readonly isStable: boolean; add(input: I): R | null }
/** What the library gives for each bar, once it has enough of them. */
export const run = <I, R>(calculation: Calculation<I, R>, inputs: readonly I[]): (R | null)[] => inputs.map((input) => {
  const result = calculation.add(input);
  return calculation.isStable ? result : null;
});

export const one = (values: Values, as: NamedLine["as"] = "main"): NamedLine[] => [{ name: "", values, as }];
/** Several numbers of one result. */
export const several = <R>(results: readonly (R | null)[], names: readonly (readonly [name: string, of: (result: R) => number, as: NamedLine["as"]])[]): NamedLine[] =>
  names.map(([name, of, as]) => ({ name, as, values: results.map((r) => r && of(r)) }));

/** The same but for the way numbers are stored: 10.3 - 10.1 isn't quite 0.2. */
const EQUAL = 1e-9;
/** Wilder's directional movement. Where a bar goes as far beyond the one before on both sides, neither counts; in the library both do. */
export function directions(bars: readonly Bar[], over: number): { plus: Values; minus: Values; strength: Values } {
  /** How far it goes beyond on the side of `ahead`, if that's the further one. */
  const moves = (ahead: (now: Bar, before: Bar) => number, other: (now: Bar, before: Bar) => number): Values => bars.map((b, i) => {
    const before = bars[i - 1], by = before ? ahead(b, before) : 0;
    return before ? (by > 0 && by - other(b, before) > EQUAL * b.close ? by : 0) : null;
  });
  const up = (now: Bar, before: Bar) => now.high - before.high, down = (now: Bar, before: Bar) => before.low - now.low;
  const range = atr(bars, over), wilder = (values: Values) => smoothed(values, over, 1 / over);
  const part = (moved: Values) => map(wilder(moved), (v, i) => (range[i] ? (100 * v) / range[i] : 0));
  const plus = part(moves(up, down)), minus = part(moves(down, up));
  return { plus, minus, strength: wilder(map(plus, (v, i) => (v + minus[i]! ? (100 * Math.abs(v - minus[i]!)) / (v + minus[i]!) : 0))) };
}

export const percentApart = (bars: readonly Bar[], fast: number, slow: number, of = closes): Values => {
  const long = ema(of(bars), Math.max(fast, slow));
  return map(ema(of(bars), Math.min(fast, slow)), (v, i) => (long[i] ? (100 * (v - long[i])) / long[i] : null));
};
export const volumes = (bars: readonly Bar[]) => bars.map((b) => b.volume);

/** The true range of each bar but the first. */
export const ranges = (bars: readonly Bar[]): Values => bars.map((b, i) => {
  const before = bars[i - 1]?.close;
  return before === undefined ? null : Math.max(b.high, before) - Math.min(b.low, before);
});
