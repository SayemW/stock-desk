/*! trading-signals 8.4.1, https://github.com/bennycode/trading-signals

MIT License

Copyright (c) 2020 Benny Neugebauer

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.
*/
// The chart's further indicators, in one table. Loaded when one is first used, so nothing of the first picture may import it.
// Each is held against another source in test/more-indicators.test.ts; one without that has no place here.
import {
  AD, ADOSC, ALMA, AO, Alligator, Aroon, BOP, BollingerBands, CCI, CMF, CMO, ChandeKrollStop, ChandelierExit, CoppockCurve, DonchianChannels, FisherTransform,
  HMA, IchimokuCloud, KAMA, KST, LinearRegression, MFI, MOM, NVI, OBV, PMO, PSAR, PVI, PVT, PercentB, ROC, RelativeVigorIndex, StochasticOscillator, SuperTrend,
  TRIMA, UltimateOscillator, VWAP, VWMA, VortexIndicator, WMA, WilliamsR,
} from "trading-signals";
import { atr, ema, rsi, smoothed, type Input } from "./indicators.ts";
import { sma } from "./series.ts";
import type { Bar } from "./types.ts";
import { hasVolume } from "./volume.ts";

type Values = (number | null)[];
/** `day`: of an intraday chart, whose line begins anew each session. */
type Within = "day";
/** One line of an indicator. `name` where it has more than one. */
export interface NamedLine { name: string; values: Values; as: "main" | "side" | "columns" | "dots" }
export interface MoreKind {
  name: string;
  short: string;
  inputs: Input[];
  /** Whether it has a scale, and so a strip, of its own. */
  pane: boolean;
  /** The ends of its scale, where it has any. */
  scale?: [low: number, high: number];
  /** Where it's usually called high and low, or its middle. */
  marks?: number[];
  only?: Within;
  /** What it needs beside high, low and close. A bar without it is passed over, and has no value. */
  needs?: "volume" | "open";
  /** `days`: the day of each bar. */
  lines(bars: readonly Bar[], values: readonly number[], days: readonly string[]): NamedLine[];
}

const length = (start: number, name = "Bars"): Input => ({ name, start, min: 2, max: 400, step: 1 });
const times = (start: number, name = "Times"): Input => ({ name, start, min: 0.1, max: 10, step: 0.1 });

const closes = (bars: readonly Bar[]) => bars.map((b) => b.close);
const map = (values: Values, of: (value: number, at: number) => number | null | undefined): Values => values.map((v, i) => (v === null ? null : (of(v, i) ?? null)));
const less = (a: Values, b: Values): Values => map(a, (v, i) => (b[i] == null ? null : v - b[i]));
/** Averages of averages: `sma` for values that begin late. */
const mean = (values: Values, over: number): Values => {
  const from = values.findIndex((v) => v !== null);
  return from < 0 ? values : [...values.slice(0, from), ...sma(values.slice(from) as number[], over)];
};

interface Calculation<I, R> { readonly isStable: boolean; add(input: I): R | null }
/** What the library gives for each bar, once it has enough of them. */
const run = <I, R>(calculation: Calculation<I, R>, inputs: readonly I[]): (R | null)[] => inputs.map((input) => {
  const result = calculation.add(input);
  return calculation.isStable ? result : null;
});

const one = (values: Values, as: NamedLine["as"] = "main"): NamedLine[] => [{ name: "", values, as }];
/** Several numbers of one result. */
const several = <R>(results: readonly (R | null)[], names: readonly (readonly [name: string, of: (result: R) => number, as: NamedLine["as"]])[]): NamedLine[] =>
  names.map(([name, of, as]) => ({ name, as, values: results.map((r) => r && of(r)) }));

/** The same but for the way numbers are stored: 10.3 - 10.1 isn't quite 0.2. */
const EQUAL = 1e-9;
/** Wilder's directional movement. Where a bar goes as far beyond the one before on both sides, neither counts; in the library both do. */
function directions(bars: readonly Bar[], over: number): { plus: Values; minus: Values; strength: Values } {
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

const percentApart = (bars: readonly Bar[], fast: number, slow: number, of = closes): Values => {
  const long = ema(of(bars), Math.max(fast, slow));
  return map(ema(of(bars), Math.min(fast, slow)), (v, i) => (long[i] ? (100 * (v - long[i])) / long[i] : null));
};
const volumes = (bars: readonly Bar[]) => bars.map((b) => b.volume);
const FAST_SLOW = [length(12, "Fast"), length(26, "Slow")];

/** Over the prices. */
const AVERAGES = {
  wma: { name: "Weighted average", short: "WMA", inputs: [length(20)], pane: false, lines: (bars, [n]) => one(run(new WMA(n!), closes(bars))) },
  hma: { name: "Hull average", short: "HMA", inputs: [length(20)], pane: false, lines: (bars, [n]) => one(run(new HMA(n!), closes(bars))) },
  dema: { name: "Double exponential average", short: "DEMA", inputs: [length(20)], pane: false, lines(bars, [n]) {
    const first = ema(closes(bars), n!), second = ema(first, n!);
    return one(map(first, (v, i) => (second[i] == null ? null : 2 * v - second[i])));
  } },
  tema: { name: "Triple exponential average", short: "TEMA", inputs: [length(20)], pane: false, lines(bars, [n]) {
    const first = ema(closes(bars), n!), second = ema(first, n!), third = ema(second, n!);
    return one(map(first, (v, i) => (third[i] == null ? null : 3 * (v - second[i]!) + third[i])));
  } },
  trima: { name: "Triangular average", short: "TRIMA", inputs: [length(20)], pane: false, lines: (bars, [n]) => one(run(new TRIMA(n!), closes(bars))) },
  rma: { name: "Smoothed average (Wilder)", short: "RMA", inputs: [length(14)], pane: false, lines: (bars, [n]) => one(smoothed(closes(bars), n!, 1 / n!)) },
  kama: { name: "Kaufman's adaptive average", short: "KAMA", inputs: [length(10)], pane: false, lines: (bars, [n]) => one(run(new KAMA(n!), closes(bars))) },
  alma: { name: "Arnaud Legoux average", short: "ALMA", inputs: [length(9)], pane: false, lines: (bars, [n]) => one(run(new ALMA(n!), closes(bars))) },
  t3: { name: "T3 average", short: "T3", inputs: [length(5), { name: "Factor", start: 0.7, min: 0, max: 1, step: 0.1 }], pane: false, lines(bars, [n, by]) {
    const steps: Values[] = [closes(bars)], b = by!;
    while (steps.length < 7) steps.push(ema(steps.at(-1)!, n!));
    const [three, four, five, six] = steps.slice(3) as [Values, Values, Values, Values];
    return one(map(six, (v, i) => -(b ** 3) * v + 3 * (b * b + b ** 3) * five[i]! - (6 * b * b + 3 * (b + b ** 3)) * four[i]! + (1 + 3 * b + b ** 3 + 3 * b * b) * three[i]!));
  } },
  linear: { name: "Linear regression", short: "LinReg", inputs: [length(14)], pane: false,
    // The library's own number is that of the bar to come.
    lines: (bars, [n]) => one(run(new LinearRegression(n!), closes(bars)).map((r) => r && r.prediction - r.slope)) },
  vwma: { name: "Volume-weighted average", short: "VWMA", inputs: [length(20)], pane: false, needs: "volume", lines: (bars, [n]) => one(run(new VWMA(n!), [...bars])) },
  vwap: { name: "VWAP", short: "VWAP", inputs: [], pane: false, needs: "volume", only: "day", lines(bars, _, days) {
    let sum = new VWAP();
    return one(bars.map((b, i) => {
      if (days[i] !== days[i - 1]) sum = new VWAP();
      return sum.add(b);
    }));
  } },
} satisfies Record<string, MoreKind>;

const CHANNELS = {
  keltner: { name: "Keltner channels", short: "Keltner", inputs: [length(20), times(2), length(10, "Range")], pane: false, lines(bars, [n, by, over]) {
    const middle = ema(closes(bars), n!), range = atr(bars, over!), away = (side: number) => map(middle, (v, i) => (range[i] == null ? null : v + side * by! * range[i]));
    return [{ name: "Upper", values: away(1), as: "main" }, { name: "Middle", values: middle, as: "side" }, { name: "Lower", values: away(-1), as: "main" }];
  } },
  donchian: { name: "Donchian channels", short: "Donchian", inputs: [length(20)], pane: false, lines: (bars, [n]) =>
    several(run(new DonchianChannels(n!), [...bars]), [["Upper", (r) => r.upper, "main"], ["Middle", (r) => r.middle, "side"], ["Lower", (r) => r.lower, "main"]]) },
  ichimoku: { name: "Ichimoku lines", short: "Ichimoku", inputs: [length(9, "Conversion"), length(26, "Base")], pane: false, lines: (bars, [conversion, base]) =>
    several(run(new IchimokuCloud({ conversionInterval: conversion!, baseInterval: base!, spanBInterval: base! }), [...bars]), [["Conversion", (r) => r.conversion, "main"], ["Base", (r) => r.base, "side"]]) },
  supertrend: { name: "Supertrend", short: "Supertrend", inputs: [length(10), times(3)], pane: false, lines: (bars, [interval, multiplier]) =>
    one(run(new SuperTrend({ interval: interval!, multiplier: multiplier! }), [...bars]).map((r) => r && r.supertrend)) },
  sar: { name: "Parabolic SAR", short: "SAR", inputs: [{ name: "Step", start: 0.02, min: 0.01, max: 0.1, step: 0.01 }, { name: "Most", start: 0.2, min: 0.11, max: 1, step: 0.01 }], pane: false,
    lines: (bars, [step, most]) => one(run(new PSAR({ accelerationStep: step!, accelerationMax: most! }), [...bars]), "dots") },
  chandelier: { name: "Chandelier exit", short: "Chandelier", inputs: [length(22), times(3)], pane: false, lines: (bars, [interval, multiplier]) =>
    several(run(new ChandelierExit({ interval: interval!, multiplier: multiplier! }), [...bars]), [["Long", (r) => r.long, "main"], ["Short", (r) => r.short, "side"]]) },
  chandeKroll: { name: "Chande Kroll stop", short: "Chande Kroll", inputs: [length(10), times(1), length(9, "Stop")], pane: false, lines: (bars, [interval, multiplier, stopInterval]) =>
    several(run(new ChandeKrollStop({ interval: interval!, multiplier: multiplier!, stopInterval: stopInterval! }), [...bars]), [["Long", (r) => r.longStop, "main"], ["Short", (r) => r.shortStop, "side"]]) },
  alligator: { name: "Alligator", short: "Alligator", inputs: [], pane: false, lines: (bars) =>
    several(run(new Alligator(), [...bars]), [["Jaw", (r) => r.jaw, "side"], ["Teeth", (r) => r.teeth, "main"], ["Lips", (r) => r.lips, "side"]]) },
} satisfies Record<string, MoreKind>;

/** In strips of their own. */
const MOMENTUM = {
  stochastic: { name: "Stochastic", short: "Stoch", inputs: [length(14), { ...length(3, "Smoothing"), min: 1 }, length(3, "Signal")], pane: true, scale: [0, 100], marks: [80, 20], lines: (bars, [kPeriod, kSlowingPeriod, dPeriod]) =>
    several(run(new StochasticOscillator({ kPeriod: kPeriod!, kSlowingPeriod: kSlowingPeriod!, dPeriod: dPeriod! }), [...bars]), [["%K", (r) => r.stochK, "main"], ["%D", (r) => r.stochD, "side"]]) },
  stochRsi: { name: "Stochastic RSI", short: "StochRSI", inputs: [length(14, "RSI"), length(14), length(3, "Smoothing"), length(3, "Signal")], pane: true, scale: [0, 100], marks: [80, 20], lines(bars, [of, n, k, d]) {
    const strength = rsi(closes(bars), of!), place = map(strength, (v, i) => {
      const window = strength.slice(Math.max(0, i - n! + 1), i + 1), low = Math.min(...window as number[]), high = Math.max(...window as number[]);
      return window.length < n! || window.includes(null) ? null : high > low ? (100 * (v - low)) / (high - low) : 0;
    }), smooth = mean(place, k!);
    return [{ name: "%K", values: smooth, as: "main" }, { name: "%D", values: mean(smooth, d!), as: "side" }];
  } },
  cci: { name: "Commodity channel index", short: "CCI", inputs: [length(20)], pane: true, marks: [100, -100], lines: (bars, [n]) => one(run(new CCI(n!), [...bars])) },
  williams: { name: "Williams %R", short: "%R", inputs: [length(14)], pane: true, scale: [-100, 0], marks: [-20, -80], lines: (bars, [n]) => one(run(new WilliamsR(n!), [...bars])) },
  roc: { name: "Rate of change, %", short: "ROC", inputs: [length(10)], pane: true, marks: [0], lines: (bars, [n]) => one(map(run(new ROC(n!), closes(bars)), (v) => 100 * v)) },
  momentum: { name: "Momentum", short: "Mom", inputs: [length(10)], pane: true, marks: [0], lines: (bars, [n]) => one(run(new MOM(n!), closes(bars))) },
  ppo: { name: "Percentage price oscillator", short: "PPO", inputs: [...FAST_SLOW, length(9, "Signal")], pane: true, marks: [0], lines(bars, [fast, slow, n]) {
    const line = percentApart(bars, fast!, slow!), signal = ema(line, n!);
    return [{ name: "Difference", values: less(line, signal), as: "columns" }, { name: "PPO", values: line, as: "main" }, { name: "Signal", values: signal, as: "side" }];
  } },
  cmo: { name: "Chande momentum", short: "CMO", inputs: [length(14)], pane: true, scale: [-100, 100], marks: [50, -50], lines: (bars, [n]) => one(run(new CMO(n!), closes(bars))) },
  awesome: { name: "Awesome oscillator", short: "AO", inputs: [length(5, "Fast"), length(34, "Slow")], pane: true, marks: [0], lines: (bars, [fast, slow]) => one(run(new AO(Math.min(fast!, slow!), Math.max(fast!, slow!)), [...bars]), "columns") },
  ultimate: { name: "Ultimate oscillator", short: "UO", inputs: [length(7, "Short"), length(14, "Middle"), length(28, "Long")], pane: true, scale: [0, 100], marks: [70, 30], lines: (bars, periods) => {
    const [short, middle, long] = [...periods].sort((a, b) => a - b);
    return one(run(new UltimateOscillator({ shortPeriod: short!, mediumPeriod: middle!, longPeriod: long! }), [...bars]));
  } },
  trix: { name: "TRIX, %", short: "TRIX", inputs: [length(15)], pane: true, marks: [0], lines(bars, [n]) {
    const smooth = ema(ema(ema(closes(bars), n!), n!), n!);
    return one(map(smooth, (v, i) => (smooth[i - 1] ? 100 * (v / smooth[i - 1]! - 1) : null)));
  } },
  tsi: { name: "True strength index", short: "TSI", inputs: [length(25, "Long"), length(13, "Short"), length(13, "Signal")], pane: true, marks: [0], lines(bars, [long, short, n]) {
    const moves = bars.map((b, i) => (i ? b.close - bars[i - 1]!.close : null)), twice = (values: Values) => ema(ema(values, long!), short!);
    const size = twice(map(moves, Math.abs)), line = map(twice(moves), (v, i) => (size[i] ? (100 * v) / size[i] : 0));
    return [{ name: "TSI", values: line, as: "main" }, { name: "Signal", values: ema(line, n!), as: "side" }];
  } },
  coppock: { name: "Coppock curve", short: "Coppock", inputs: [length(14, "Long"), length(11, "Short"), length(10, "Average")], pane: true, marks: [0], lines: (bars, [long, short, n]) =>
    one(run(new CoppockCurve({ longRocInterval: long!, shortRocInterval: short!, wmaInterval: n! }), closes(bars))) },
  kst: { name: "Know sure thing", short: "KST", inputs: [length(9, "Signal")], pane: true, marks: [0], lines(bars, [n]) {
    const line = run(new KST(), closes(bars));
    return [{ name: "KST", values: line, as: "main" }, { name: "Signal", values: mean(line, n!), as: "side" }];
  } },
  pmo: { name: "Price momentum oscillator", short: "PMO", inputs: [length(35, "First"), length(20, "Second"), length(10, "Signal")], pane: true, marks: [0], lines: (bars, [first, second, n]) =>
    several(run(new PMO({ smoothing1: first!, smoothing2: second!, signalInterval: n! }), closes(bars)), [["PMO", (r) => r.pmo, "main"], ["Signal", (r) => r.signal, "side"]]) },
  fisher: { name: "Fisher transform", short: "Fisher", inputs: [length(9)], pane: true, marks: [0], lines: (bars, [n]) => one(run(new FisherTransform(n!), [...bars])) },
  vigor: { name: "Relative vigor index", short: "RVGI", inputs: [length(10)], pane: true, marks: [0], needs: "open", lines: (bars, [n]) =>
    several(run(new RelativeVigorIndex(n!), [...bars]), [["RVGI", (r) => r.rvgi, "main"], ["Signal", (r) => r.signal, "side"]]) },
  balance: { name: "Balance of power", short: "BOP", inputs: [], pane: true, scale: [-1, 1], marks: [0], needs: "open", lines: (bars) => one(run(new BOP(), [...bars])) },
} satisfies Record<string, MoreKind>;

const TREND = {
  adx: { name: "Average directional index", short: "ADX", inputs: [length(14)], pane: true, marks: [25], lines(bars, [n]) {
    const { plus, minus, strength } = directions(bars, n!);
    return [{ name: "ADX", values: strength, as: "main" }, { name: "+DI", values: plus, as: "side" }, { name: "−DI", values: minus, as: "side" }];
  } },
  aroon: { name: "Aroon", short: "Aroon", inputs: [length(25)], pane: true, scale: [0, 100], marks: [70, 30], lines: (bars, [n]) =>
    several(run(new Aroon(n!), [...bars]), [["Up", (r) => r.aroonUp, "main"], ["Down", (r) => r.aroonDown, "side"]]) },
  vortex: { name: "Vortex indicator", short: "Vortex", inputs: [length(14)], pane: true, marks: [1], lines: (bars, [n]) =>
    several(run(new VortexIndicator(n!), [...bars]), [["+VI", (r) => r.plus, "main"], ["−VI", (r) => r.minus, "side"]]) },
  natr: { name: "True range, % of the price", short: "NATR", inputs: [length(14)], pane: true, lines: (bars, [n]) => one(map(atr(bars, n!), (v, i) => (100 * v) / bars[i]!.close)) },
  bandwidth: { name: "Width of the bands, %", short: "Band width", inputs: [length(20), times(2, "Deviations")], pane: true, lines: (bars, [n, by]) =>
    one(run(new BollingerBands(n!, by!), closes(bars)).map((r) => r && (100 * (r.upper - r.lower)) / r.middle)) },
  percentB: { name: "Place within the bands (%B)", short: "%B", inputs: [length(20), times(2, "Deviations")], pane: true, marks: [1, 0], lines: (bars, [n, by]) => one(run(new PercentB({ interval: n!, deviationMultiplier: by! }), closes(bars))) },
} satisfies Record<string, MoreKind>;

const VOLUME = {
  obv: { name: "On-balance volume", short: "OBV", inputs: [], pane: true, needs: "volume", lines: (bars) => one(run(new OBV(2), [...bars])) },
  adl: { name: "Accumulation/distribution line", short: "Accumulation/distribution line", inputs: [], pane: true, needs: "volume", lines: (bars) => one(run(new AD(), [...bars])) },
  chaikin: { name: "Chaikin oscillator", short: "Chaikin", inputs: [length(3, "Fast"), length(10, "Slow")], pane: true, marks: [0], needs: "volume", lines: (bars, [fast, slow]) =>
    one(run(new ADOSC({ fastPeriod: Math.min(fast!, slow!), slowPeriod: Math.max(fast!, slow!) }), [...bars])) },
  cmf: { name: "Chaikin money flow", short: "CMF", inputs: [length(20)], pane: true, marks: [0], needs: "volume", lines: (bars, [n]) => one(run(new CMF(n!), [...bars])) },
  mfi: { name: "Money flow index", short: "MFI", inputs: [length(14)], pane: true, scale: [0, 100], marks: [80, 20], needs: "volume", lines: (bars, [n]) => one(run(new MFI(n!), [...bars])) },
  force: { name: "Force index", short: "Force", inputs: [length(13)], pane: true, marks: [0], needs: "volume", lines: (bars, [n]) => one(ema(bars.map((b, i) => (i ? (b.close - bars[i - 1]!.close) * b.volume : null)), n!)) },
  pvo: { name: "Percentage volume oscillator", short: "PVO", inputs: FAST_SLOW, pane: true, marks: [0], needs: "volume", lines: (bars, [fast, slow]) => one(percentApart(bars, fast!, slow!, volumes)) },
  pvt: { name: "Price and volume trend", short: "PVT", inputs: [], pane: true, needs: "volume", lines: (bars) => one(run(new PVT(), [...bars])) },
  nvi: { name: "Negative volume index", short: "NVI", inputs: [], pane: true, needs: "volume", lines: (bars) => one(run(new NVI(), [...bars])) },
  pvi: { name: "Positive volume index", short: "PVI", inputs: [], pane: true, needs: "volume", lines: (bars) => one(run(new PVI(), [...bars])) },
} satisfies Record<string, MoreKind>;

export const MORE_KINDS = { ...AVERAGES, ...CHANNELS, ...MOMENTUM, ...TREND, ...VOLUME } as const;
export type MoreName = keyof typeof MORE_KINDS;

const HAS = { volume: hasVolume, open: (b: Bar) => b.open > 0 };

/** The lines of one, with a value or null for each of `bars`. Those that lack what it needs are passed over, as in our averages of the volume. */
export function moreLines(kind: MoreName, bars: readonly Bar[], values: readonly number[], days: readonly string[] = []): NamedLine[] {
  const { needs, lines }: MoreKind = MORE_KINDS[kind], has = needs ? bars.map(HAS[needs]) : [];
  if (!has.includes(false)) return lines(bars, values, days);
  const places = bars.flatMap((_, i) => (has[i] ? [i] : [])), found = lines(places.map((i) => bars[i]!), values, places.map((i) => days[i] ?? ""));
  return found.map((line) => {
    const all: Values = bars.map(() => null);
    places.forEach((place, i) => { all[place] = line.values[i] ?? null; });
    return { ...line, values: all };
  });
}
