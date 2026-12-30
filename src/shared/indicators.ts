// The arithmetic of the chart's indicators, bar by bar, whatever the length of a bar.
import { sma } from "./series.ts";

type Values = (number | null)[];
interface Candle { high: number; low: number; close: number }

export interface Input { name: string; start: number; min: number; max: number; step: number }
const length = (start: number, name = "Bars"): Input => ({ name, start, min: 2, max: 400, step: 1 });

interface Kind {
  name: string;
  short: string;
  inputs: Input[];
  /** Whether it has a scale, and so a pane, of its own. */
  pane: boolean;
}

export const KINDS = {
  sma: { name: "Simple average", short: "SMA", inputs: [length(50)], pane: false },
  ema: { name: "Exponential average", short: "EMA", inputs: [length(21)], pane: false },
  bands: { name: "Bands", short: "Bands", inputs: [length(20), { name: "Deviations", start: 2, min: 0.5, max: 5, step: 0.5 }], pane: false },
  rsi: { name: "RSI", short: "RSI", inputs: [length(14)], pane: true },
  macd: { name: "MACD", short: "MACD", inputs: [length(12, "Fast"), length(26, "Slow"), length(9, "Signal")], pane: true },
  atr: { name: "True range", short: "ATR", inputs: [length(14)], pane: true },
} satisfies Record<string, Kind>;
export type KindName = keyof typeof KINDS;
export const KIND_NAMES = Object.keys(KINDS) as KindName[];

export interface Indicator {
  kind: KindName;
  /** One for each of the kind's inputs. */
  values: number[];
  /** Which of the chart's colours it has, for as long as it's there. */
  color: number;
}

/** As many as there are colours, and few enough panes to leave the prices room. */
export const MOST = 6;
export const MOST_PANES = 3;

export function canAdd(chosen: readonly Indicator[], kind: KindName): boolean {
  return chosen.length < MOST && (!KINDS[kind].pane || chosen.filter((i) => KINDS[i.kind].pane).length < MOST_PANES);
}

/** With another of a kind, in the first colour that's free. */
export function added(chosen: readonly Indicator[], kind: KindName): Indicator[] {
  if (!canAdd(chosen, kind)) return [...chosen];
  const color = Array.from({ length: MOST }, (_, i) => i).find((i) => chosen.every((c) => c.color !== i))!;
  return [...chosen, { kind, values: KINDS[kind].inputs.map((input) => input.start), color }];
}

/** A number typed for an input, kept within its limits; null where it's no number. */
export function fitting(kind: KindName, place: number, value: unknown): number | null {
  const input: Input | undefined = KINDS[kind].inputs[place];
  if (!input || typeof value !== "number" || !Number.isFinite(value)) return null;
  return Math.min(input.max, Math.max(input.min, Math.round(value / input.step) * input.step));
}

/** The choice kept from an earlier visit, without anything in it that isn't right. */
export function readIndicators(text: string | null): Indicator[] {
  let saved: unknown = null;
  try {
    saved = JSON.parse(text ?? "null");
  } catch { /* Nothing chosen, then. */ }
  let chosen: Indicator[] = [];
  for (const { kind, values } of Array.isArray(saved) ? (saved as (Partial<Indicator> | null)[]).map((i) => i ?? {}) : []) {
    if (!KIND_NAMES.includes(kind!) || !Array.isArray(values)) continue;
    const fit = KINDS[kind!].inputs.map((_, i) => fitting(kind!, i, values[i]));
    if (fit.includes(null) || !canAdd(chosen, kind!)) continue;
    chosen = added(chosen, kind!);
    chosen.at(-1)!.values = fit as number[];
  }
  return chosen;
}

export function labelOf({ kind, values }: Indicator): string {
  return `${KINDS[kind].short} ${kind === "bands" ? values.join(" ± ") : values.join("/")}`;
}

/** A mean that moves by `share` of the way to each new value, from the plain mean of the first `length` on. */
export function smoothed(values: Values, length: number, share: number): Values {
  let sum = 0, count = 0, mean: number | null = null;
  return values.map((value) => {
    if (value === null) return mean;
    if (mean !== null) return (mean += (value - mean) * share);
    sum += value;
    return ++count === length ? (mean = sum / length) : null;
  });
}

export const ema = (values: Values, length: number) => smoothed(values, length, 2 / (length + 1));

const minus = (a: Values, b: Values): Values => a.map((x, i) => (x === null || b[i] == null ? null : x - b[i]));

/** Average rises against average falls, from 0 to 100, both averaged as Wilder did. */
export function rsi(closes: number[], length: number): Values {
  const moves = closes.map((close, i) => (i ? close - closes[i - 1]! : null));
  const rises = smoothed(moves.map((m) => m && Math.max(m, 0)), length, 1 / length);
  const falls = smoothed(moves.map((m) => m && Math.max(-m, 0)), length, 1 / length);
  return rises.map((rise, i) => {
    const fall = falls[i];
    if (rise === null || fall == null) return null;
    // A price that never moved is neither strong nor weak.
    return rise + fall === 0 ? 50 : (100 * rise) / (rise + fall);
  });
}

/** How far a bar goes, from the close before it where that is outside, averaged as Wilder did. */
export function atr(bars: readonly Candle[], length: number): Values {
  const ranges = bars.map(({ high, low }, i) => {
    const before = bars[i - 1]?.close;
    return before === undefined ? null : Math.max(high, before) - Math.min(low, before);
  });
  return smoothed(ranges, length, 1 / length);
}

/** An average, and lines so many standard deviations of the same bars' closes over and under it. */
export function bands(closes: number[], length: number, deviations: number) {
  const middle: Values = sma(closes, length);
  const away = middle.map((mean, i) => {
    if (mean === null) return null;
    const variance = closes.slice(i - length + 1, i + 1).reduce((sum, close) => sum + (close - mean) ** 2, 0) / length;
    return deviations * Math.sqrt(variance);
  });
  return { middle, over: middle.map((m, i) => m && m + away[i]!), under: middle.map((m, i) => m && m - away[i]!) };
}

export function macd(closes: number[], one: number, other: number, signalLength: number) {
  const line = minus(ema(closes, Math.min(one, other)), ema(closes, Math.max(one, other)));
  const signal = ema(line, signalLength);
  return { line, signal, difference: minus(line, signal) };
}

/** What an indicator draws: its own line first, and those beside it. */
export interface Line { values: Values; as: "main" | "side" | "columns" }

export function linesOf({ kind, values: [a = 0, b = 0, c = 0] }: Indicator, bars: readonly Candle[]): Line[] {
  const closes = bars.map((bar) => bar.close);
  const main = (values: Values): Line => ({ values, as: "main" });
  const side = (values: Values): Line => ({ values, as: "side" });
  switch (kind) {
    case "sma": return [main(sma(closes, a))];
    case "ema": return [main(ema(closes, a))];
    case "rsi": return [main(rsi(closes, a))];
    case "atr": return [main(atr(bars, a))];
    case "bands": {
      const { middle, over, under } = bands(closes, a, b);
      return [main(over), side(middle), main(under)];
    }
    case "macd": {
      const { line, signal, difference } = macd(closes, a, b, c);
      return [{ values: difference, as: "columns" }, main(line), side(signal)];
    }
  }
}
