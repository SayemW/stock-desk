// Question 1: which measure of buying and selling comes closest to the reference's letters.
import { countBelow, pressureLetter } from "../../src/shared/formulas.ts";
import { positions } from "../../src/shared/ratings.ts";
import type { Bar } from "../../src/shared/types.ts";
import { fixed, furthest, GAP_HEAD, gapCells, isFitted, meanGap, stepOf, STEPS, table, within, type Pair } from "./text.ts";

/** The most days a measure looks back. */
const DAYS = 130;
const SIGNALS = {
  "close in the day's range": (d: DayFacts) => d.place,
  "range + 5 x change (now)": (d: DayFacts) => d.place + 5 * d.held,
  "range + 10 x change": (d: DayFacts) => d.place + 10 * d.held,
  "range + 20 x change": (d: DayFacts) => d.place + 20 * d.held,
  "range without the close before": (d: DayFacts) => d.inner,
  "up day or down day": (d: DayFacts) => Math.sign(d.change),
  "change, held at 8%": (d: DayFacts) => d.held,
  "change, held at 3%": (d: DayFacts) => Math.max(-0.03, Math.min(0.03, d.change)),
};
const VOLUMES = {
  volume: (d: DayFacts) => d.volume,
  "square root of volume": (d: DayFacts) => Math.sqrt(d.volume),
  "volume against its average, up to 3": (d: DayFacts) => Math.min(3, d.volume / d.usual || 0),
  "no volume": () => 1,
};
const AGES = {
  "all days alike": () => 1,
  "newest counts most": (age: number, length: number) => length - age,
  "newest far more": (age: number, length: number) => 0.5 ** (age / (length / 4)),
};
const LENGTHS = [20, 35, 50, 65, 90, 130];

interface DayFacts { place: number; inner: number; change: number; held: number; volume: number; usual: number }
type Signal = keyof typeof SIGNALS;
type Volume = keyof typeof VOLUMES;
type Age = keyof typeof AGES;

/** A stock's latest days, newest first, in the forms the measures use. */
export interface Trading {
  signals: Record<Signal, Float64Array>;
  volumes: Record<Volume, Float64Array>;
  /** Traded a day, in dollars, over 50 days. */
  dollars: number;
  /** How the price itself has gone. */
  trend: number[];
  score: number;
}

const placeIn = (close: number, low: number, high: number) => (high > low ? (2 * close - low - high) / (high - low) : 0);

export function tradingOf(all: readonly Bar[]): Trading | null {
  const bars = all.filter((b) => !b.partial);
  if (bars.length <= 50 || bars.slice(-DAYS - 1).some((b) => !(b.close > 0) || b.high < b.low)) return null;
  const usual = bars.slice(-50).reduce((sum, b) => sum + b.volume, 0) / 50;
  const facts = Array.from({ length: Math.min(DAYS, bars.length - 1) }, (_, age): DayFacts => {
    const { high, low, close, volume } = bars.at(-1 - age)!, before = bars.at(-2 - age)!.close, change = close / before - 1;
    return { place: placeIn(close, Math.min(low, before), Math.max(high, before)), inner: placeIn(close, low, high), change, held: Math.max(-0.08, Math.min(0.08, change)), volume, usual };
  });
  const each = <K extends string>(of: Record<K, (d: DayFacts) => number>) =>
    Object.fromEntries(Object.entries<(d: DayFacts) => number>(of).map(([name, make]) => [name, Float64Array.from(facts, make)])) as Record<K, Float64Array>;
  const close = bars.at(-1)!.close, year = bars.slice(-252);
  const trend = [21, 63, 126, 252].map((back) => close / (bars.at(-1 - back) ?? bars[0]!).close);
  const trading = { signals: each(SIGNALS), volumes: each(VOLUMES), dollars: bars.slice(-50).reduce((sum, b) => sum + b.close * b.volume, 0) / 50, trend: [...trend, close / Math.max(...year.map((b) => b.high))] };
  return { ...trading, score: scoreOf(trading, { signal: "range + 5 x change (now)", volume: "volume", age: "newest counts most", length: 50 }) };
}

export interface Measure { signal: Signal; volume: Volume; age: Age; length: number }
const nameOf = (m: Measure) => `${m.length} days, ${m.signal}, ${m.volume}, ${m.age}`;

/** Days that weigh nothing give the middle, not a gap: the reference may still have a letter there. */
export function scoreOf({ signals, volumes }: Pick<Trading, "signals" | "volumes">, { signal, volume, age, length }: Measure): number {
  const values = signals[signal], amounts = volumes[volume], weigh = AGES[age], days = Math.min(length, values.length);
  let sum = 0, total = 0;
  for (let i = 0; i < days; i++) {
    const weight = weigh(i, length) * amounts[i]!;
    sum += weight * values[i]!;
    total += weight;
  }
  return total ? sum / total : 0;
}

type Scored = readonly { symbol: string; score: number; theirs: number }[];

/** How alike two orders are, 1 for the same one: it needs no limits between letters. */
export function likeness(list: Scored): number {
  const a = positions(list.map((x) => [x.symbol, x.score])), b = positions(list.map((x) => [x.symbol, x.theirs])), middle = (list.length - 1) / 2;
  let both = 0, first = 0, second = 0;
  for (const { symbol } of list) {
    const x = a.get(symbol)! - middle, y = b.get(symbol)! - middle;
    both += x * y; first += x * x; second += y * y;
  }
  return first && second ? both / Math.sqrt(first * second) : 0;
}

/** Letters by limits that give the fitted half as many of each letter as the reference has there. */
export function lettered(list: Scored): Pair[] {
  const fit = list.filter((x) => isFitted(x.symbol)), sorted = Float64Array.from(fit, (x) => x.score).sort();
  const upTo = STEPS.map((_, step) => fit.filter((x) => x.theirs <= step).length);
  return list.filter((x) => !isFitted(x.symbol)).map(({ symbol, score, theirs }) => {
    const below = countBelow(sorted, score);
    return { symbol, theirs, ours: Math.max(0, upTo.findIndex((count) => below < count) + 1 || STEPS.length) - 1 };
  });
}

const all = <K extends string>(of: Record<K, unknown>) => Object.keys(of) as K[];
const measures = () => all(SIGNALS).flatMap((signal) => all(VOLUMES).flatMap((volume) => all(AGES).flatMap((age) => LENGTHS.map((length): Measure => ({ signal, volume, age, length })))));

/** The weights that bring the features closest to `target`, by least squares held back a little. */
export function weightsFor(features: readonly (readonly number[])[], target: readonly number[]): number[] {
  const n = features[0]!.length;
  const rows = Array.from({ length: n }, (_, i) => [
    ...Array.from({ length: n }, (_, j) => features.reduce((sum, f) => sum + f[i]! * f[j]!, 0) + (i === j ? features.length * 1e-4 : 0)),
    features.reduce((sum, f, at) => sum + f[i]! * target[at]!, 0),
  ]);
  for (let i = 0; i < n; i++) {
    const lead = rows[i]!;
    rows.forEach((row, at) => {
      if (at === i) return;
      const times = row[i]! / lead[i]!;
      for (let j = i; j <= n; j++) row[j]! -= times * lead[j]!;
    });
  }
  return rows.map((row, i) => row[n]! / row[i]!);
}

interface Stock { symbol: string; theirs: number; trading: Trading }

/** Many measures together: about the most that prices and volumes can say of the letters. */
function together(stocks: readonly Stock[], withTrend: boolean): Scored {
  const signals: Signal[] = ["close in the day's range", "range without the close before", "up day or down day", "change, held at 8%"];
  const each = signals.flatMap((signal) => (["volume", "no volume"] as const).flatMap((volume) => [10, 25, 50, 65, 130].map((length) => (t: Trading) => scoreOf(t, { signal, volume, age: "all days alike", length }))));
  const makers = withTrend ? [...each, ...[0, 1, 2, 3, 4].map((i) => (t: Trading) => t.trend[i]!), (t: Trading) => t.dollars] : each;
  const places = makers.map((make) => positions(stocks.map((s) => [s.symbol, make(s.trading)])));
  const features = stocks.map(({ symbol }) => places.map((place) => place.get(symbol)! / stocks.length - 0.5));
  const rank = positions(stocks.map((s) => [s.symbol, s.theirs])), fit = stocks.flatMap((s, i) => (isFitted(s.symbol) ? [i] : []));
  const weights = weightsFor(fit.map((i) => features[i]!), fit.map((i) => rank.get(stocks[i]!.symbol)! / stocks.length - 0.5));
  return stocks.map(({ symbol, theirs }, i) => ({ symbol, theirs, score: weights.reduce((sum, w, j) => sum + w * features[i]![j]!, 0) }));
}

function spread(stocks: readonly Stock[], ours: readonly Pair[]) {
  const percent = (list: readonly number[], step: number) => `${fixed((100 * list.filter((x) => x === step).length) / list.length)}%`;
  const best = STEPS.map((letter, i) => ({ letter, i })).reverse();
  return table([["", ...best.map((s) => s.letter)], ["theirs", ...best.map((s) => percent(stocks.map((x) => x.theirs), s.i))], ["ours", ...best.map((s) => percent(ours.map((x) => x.ours), s.i))]]);
}

export function buyingReport(trading: ReadonlyMap<string, Trading>, letters: ReadonlyMap<string, string>): string[] {
  const stocks = [...letters].flatMap(([symbol, letter]): Stock[] => {
    const own = trading.get(symbol);
    return own ? [{ symbol, theirs: stepOf(letter), trading: own }] : [];
  });
  if (stocks.length < 200) return ["Too few stocks to say anything."];
  const now = stocks.map((s): Pair => ({ symbol: s.symbol, theirs: s.theirs, ours: stepOf(pressureLetter(s.trading.score)) }));
  const dollars = new Map(stocks.map((s) => [s.symbol, s.trading.dollars]));
  const size = (from: number, to: number) => now.filter((p) => dollars.get(p.symbol)! >= from && dollars.get(p.symbol)! < to);
  const scored = (m: Measure): Scored => stocks.map((s) => ({ symbol: s.symbol, theirs: s.theirs, score: scoreOf(s.trading, m) }));
  const half = (list: Scored, fitted: boolean) => list.filter((x) => isFitted(x.symbol) === fitted);
  const ranked = measures().map((measure) => ({ measure, like: likeness(half(scored(measure), true)) })).sort((a, b) => b.like - a.like);
  const judged = (name: string, list: Scored) => {
    const pairs = lettered(list);
    return [name, fixed(likeness(half(list, true)), 3), fixed(likeness(half(list, false)), 3), within(pairs, 0), within(pairs, 1), fixed(meanGap(pairs))];
  };
  const current: Measure = { signal: "range + 5 x change (now)", volume: "volume", age: "newest counts most", length: 50 };
  return [
    "A step is from one letter to the next, as from B to B+.",
    table([["", ...GAP_HEAD], ["as now", ...gapCells(now)], ["  under $1M traded a day", ...gapCells(size(0, 1e6))], ["  $1M to $20M", ...gapCells(size(1e6, 2e7))], ["  $20M or more", ...gapCells(size(2e7, Infinity))]]),
    spread(stocks, now),
    `Other measures, ${ranked.length} tried. The limits between letters are set on half 1 for each, and the letters judged on half 2.\nAlike: 1 is the same order of stocks, 0 no relation.`,
    table([["", "alike, half 1", "alike, half 2", "same", "within 1", "mean gap"],
      judged("as now, with fitted limits", scored(current)), ...ranked.slice(0, 10).map(({ measure }) => judged(nameOf(measure), scored(measure))),
      judged("40 measures together", together(stocks, false)), judged("the same with the price's trend and dollars traded", together(stocks, true))]),
    furthest(now, (step) => STEPS[step]!),
  ];
}
