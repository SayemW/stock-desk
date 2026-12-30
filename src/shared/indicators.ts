// The chart's indicators: what each is called, what can be set, and its arithmetic, bar by bar, whatever the length of a bar.
import { MORE_KINDS, type MoreKind, type MoreName } from "./more-kinds.ts";
import { barsOf, isPlain, PLACES, plainLabel, READY, type Candle, type Indicator, type Line, type Values } from "./lines.ts";
import type { moreLines } from "./more-indicators.ts";
import { sma, trueRange, type Timeframe } from "./series.ts";
import type { Bar } from "./types.ts";

/** With `choices`, the value is the place of the one chosen. */
export interface Input { name: string; start: number; min: number; max: number; step: number; choices?: readonly string[] }
const length = (start: number, name = "Length"): Input => ({ name, start, min: 2, max: 400, step: 1 });
const choice = (name: string, ...choices: string[]): Input => ({ name, start: 0, min: 0, max: choices.length - 1, step: 1, choices });
const ofAverage = (start: number) => [length(start), choice("Price", "Close", "Open", "High", "Low", "Middle of high and low", "Mean of high, low and close"), choice("Length counts", "Bars", "Days")];

type Kind = MoreKind;

export const KINDS = {
  sma: { name: "Simple average", short: "SMA", also: "moving", inputs: ofAverage(50), pane: false, average: true },
  ema: { name: "Exponential average", short: "EMA", also: "moving", inputs: ofAverage(21), pane: false, average: true },
  bands: { name: "Bands", short: "Bands", also: "Bollinger", inputs: [length(20), { name: "Deviations", start: 2, min: 0.5, max: 5, step: 0.5 }], pane: false },
  rsi: { name: "RSI", short: "RSI", also: "relative strength index", inputs: [length(14)], pane: true, scale: [0, 100], marks: [70, 30], digits: 1 },
  macd: { name: "MACD", short: "MACD", also: "convergence divergence", inputs: [length(12, "Fast"), length(26, "Slow"), length(9, "Signal")], pane: true },
  atr: { name: "Average true range", short: "ATR", also: "volatility", inputs: [length(14)], pane: true },
  adr: { name: "Average daily range", short: "ADR", also: "volatility", inputs: [length(21, "Days"), choice("Shown in", "Percent", "Dollars")], pane: true, note: "Of days on every timeframe, up to the last full one, as the figure at the top of the page." },
} satisfies Record<string, Kind>;
export type KindName = keyof typeof KINDS | MoreName;
/** All there are, ours first. An average from the further ones has the settings of ours. */
const ALL: Partial<Record<string, Kind>> = {
  ...KINDS,
  ...Object.fromEntries(Object.entries<Kind>(MORE_KINDS).map(([kind, one]) => [kind, one.average ? { ...one, inputs: ofAverage(one.inputs[0]!.start) } : one])),
};
export const KIND_NAMES = Object.keys(ALL) as KindName[];
/** Null for one that a newer page knows. */
export const kindOf = (kind: string): Kind | null => (Object.hasOwn(ALL, kind) ? ALL[kind]! : null);
const known = (kind: KindName) => ALL[kind]!;
/** The kinds a moving average can be of: they have the same settings. */
export const AVERAGES = KIND_NAMES.filter((kind) => known(kind).average);
export const isAverage = ({ kind }: Pick<Indicator, "kind">) => !!kindOf(kind)?.average;
/** Those shown before anything is looked for. */
export const USUAL: readonly KindName[] = ["sma", "ema", "bands", "vwap", "supertrend", "rsi", "macd", "stochastic", "adx", "atr", "adr", "obv"];

/** Few enough to leave the prices room. */
export const MOST_PANES = 3;

export const MOST = READY.length + PLACES.length;
const placeFor = (chosen: readonly Indicator[]) => PLACES.find((place) => chosen.every((c) => c.color !== place));

export function canAdd(chosen: readonly Indicator[], kind: KindName): boolean {
  return placeFor(chosen) !== undefined && (!known(kind).pane || chosen.filter((i) => i.strip).length < MOST_PANES);
}

/** What a kind starts with, or one of the two averages that are there from the start. */
export const usual = ({ kind, color }: Pick<Indicator, "kind" | "color">): Indicator => READY.find((ready) => ready.color === color)
  ?? { kind, values: known(kind).inputs.map((input) => input.start), color, ...(known(kind).pane && { strip: true }) };

/** With another of a kind, in the first colour that's free. */
export function added(chosen: readonly Indicator[], kind: KindName): Indicator[] {
  return canAdd(chosen, kind) ? [...chosen, usual({ kind, color: placeFor(chosen)! })] : [...chosen];
}

/** A number given for an input, kept within its limits; null where it's no number. */
export function fitting(kind: KindName, place: number, value: unknown): number | null {
  const input: Input | undefined = known(kind).inputs[place];
  if (!input || typeof value !== "number" || !Number.isFinite(value)) return null;
  // Three steps of 0.1 aren't quite 0.3.
  return Math.min(input.max, Math.max(input.min, Number((Math.round(value / input.step) * input.step).toFixed(6))));
}

/** Its numbers, and what was chosen beside them. */
function settingsOf({ kind, values }: Indicator): string {
  const inputs = kindOf(kind)?.inputs ?? [];
  const chosen = inputs.flatMap(({ choices, start, name }, i) => (choices && values[i] !== start && name !== "Length counts" && choices[values[i]!] ? [`, ${choices[values[i]!]!.toLowerCase()}`] : []));
  return values.filter((_, i) => !inputs[i]?.choices).join(kind === "bands" ? " ± " : "/") + chosen.join("");
}

const countsDays = (indicator: Indicator) => isAverage(indicator) && indicator.values[2] === 1;

/** Short, for beside its values. */
export function labelOf(indicator: Indicator, timeframe: Timeframe | "" = "D"): string {
  if (isPlain(indicator)) return plainLabel(indicator, timeframe);
  const length = countsDays(indicator) ? barsOf(indicator, timeframe) : null, { values } = indicator;
  return `${kindOf(indicator.kind)?.short ?? indicator.kind} ${settingsOf(length === null ? indicator : { ...indicator, values: values.with(0, length) })}`.trim();
}

/** Whether it's of a kind known here, with a number that fits for each thing to set: a newer page may have more to choose from. */
export const isKnown = ({ kind, values }: Indicator) => kindOf(kind)?.inputs.every((_, i) => fitting(kind, i, values[i]) === values[i]) ?? false;

/** How its values are written: with so many digits, as a volume, or as a price where that isn't said; and what stands after them. */
export const formOf = ({ kind, values }: Indicator): { digits?: MoreKind["digits"] | undefined; unit: string } => (kind === "adr" && !values[1] ? { digits: 1, unit: "%" } : { digits: kindOf(kind)?.digits, unit: "" });

/** Whether what is looked for is this kind, or the line called `title`: each word is in one of its names. */
export function isFound(query: string, kind: KindName, title = ""): boolean {
  const { name, short, also = "" } = known(kind), names = `${title} ${name} ${short} ${also}`.toLowerCase();
  return query.toLowerCase().split(/\s+/).every((word) => names.includes(word));
}
/** The kinds looked for: one of that very short name first, then those whose name begins so. The usual ones for nothing. */
export function found(query: string): KindName[] {
  const text = query.trim().toLowerCase(), first = (kind: KindName) => { const { name, short } = known(kind); return short.toLowerCase() === text ? 0 : name.toLowerCase().startsWith(text) ? 1 : 2; };
  return text ? KIND_NAMES.filter((kind) => isFound(text, kind)).sort((a, b) => first(a) - first(b)) : [...USUAL];
}

/** In words, for a list. */
export function titleOf(indicator: Indicator): string {
  const settings = settingsOf(indicator), name = kindOf(indicator.kind)?.name ?? indicator.kind;
  if (!countsDays(indicator)) return `${name} ${settings}`.trim();
  return indicator.kind === "sma" ? settings.replace(/^\d+/, "$&-day average") : `${name} ${settings.replace(/^\d+/, "$& days")}`;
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

/** The prices an average can be of, in the order they're offered. */
const PRICES: ((bar: Candle) => number)[] = [(b) => b.close, (b) => b.open ?? NaN, (b) => b.high, (b) => b.low, (b) => (b.high + b.low) / 2, (b) => (b.high + b.low + b.close) / 3];
/** What works out the further kinds: a larger file, only loaded for who has one of them. */
let more: typeof moreLines | null = null;
const isMore = (kind: string): kind is MoreName => Object.hasOwn(MORE_KINDS, kind);
/** Whether it has come, because one of these asks for it. */
export async function loadMore(chosen: readonly Indicator[]): Promise<boolean> {
  if (more || !chosen.some(({ kind }) => isMore(kind))) return false;
  more = (await import("./more-indicators.ts")).moreLines;
  return true;
}
/** Whether it can be worked out here and now. */
export const canDraw = (indicator: Indicator) => isKnown(indicator) && (!!more || !isMore(indicator.kind));

/** An average of one of the bars' prices, null in a timeframe it isn't drawn in. A bar without that price is passed over. */
function averageLine(indicator: Indicator, bars: readonly Candle[], timeframe: Timeframe | ""): Values | null {
  const length = barsOf(indicator, timeframe);
  if (length === null) return null;
  const prices = bars.map(PRICES[indicator.values[1]!] ?? PRICES[0]!), at = prices.flatMap((price, i) => (Number.isNaN(price) ? [] : [i])), known = at.map((i) => prices[i]!), { kind } = indicator;
  const values = isMore(kind) ? more!(kind, at.map((i) => ({ ...bars[i]!, close: prices[i]! }) as Bar), [length])[0]!.values : (kind === "sma" ? sma : ema)(known, length);
  const all: Values = bars.map(() => null);
  at.forEach((place, i) => { all[place] = values[i] ?? null; });
  return all;
}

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

/** How far each bar goes, from the close before it where that is outside. */
const ranges = (bars: readonly Candle[]): Values => bars.map(({ high, low }, i) => {
  const before = bars[i - 1]?.close;
  return before === undefined ? null : Math.max(high, before) - Math.min(low, before);
});

/** The same averaged as Wilder did. */
export const atr = (bars: readonly Candle[], length: number): Values => smoothed(ranges(bars), length, 1 / length);

/** Averages of what begins with the second bar. */
const late = (values: Values, length: number): Values => [null, ...sma(values.slice(1) as number[], length)];

/** The plain mean of so many true ranges, as `dailyRange` has it: in percent of the close before, or in dollars. A day still trading has the value of the last full one. */
export function adr(bars: readonly Candle[], length: number, inDollars: boolean): Values {
  const partial = bars.at(-1)?.partial, full = partial ? bars.slice(0, -1) : bars;
  if (!full.length) return bars.map(() => null);
  const values = late(inDollars ? ranges(full) : full.map((b, i) => (i ? trueRange(b.high, b.low, full[i - 1]!.close) : null)), length);
  return partial ? [...values, values.at(-1)!] : values;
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

/** The values of days on longer or shorter bars: at each that of the last day over when it ends. Within a day that's the one before, and at its last bar its own. */
function onBars(values: Values, { days, dayOf }: Days): Values {
  const ends = dayOf();
  let at = -1;
  return ends.map((day, i) => {
    const isLast = ends[i + 1] !== day;
    while (at + 1 < days.length && (days[at + 1]!.time < day || (isLast && days[at + 1]!.time === day))) at++;
    return values[at] ?? null;
  });
}

/** The stock's days, and which of them each bar on the chart ends with. */
export interface Days { days: readonly (Candle & { time: string })[]; dayOf(): readonly string[] }

/** The same of the further kinds. Some are only drawn within the day, and those need each bar's day. */
function moreOf(kind: MoreName, values: number[], bars: readonly Candle[], timeframe: Timeframe | "", daily: Days | null): Line[] {
  if (known(kind).only === "day" && timeframe) return [];
  return more!(kind, bars as Bar[], values, timeframe ? [] : daily?.dayOf());
}

/** What an indicator draws, worked out from all bars. What goes by days on every timeframe takes `daily`, where the bars aren't days. */
export function linesOf(indicator: Indicator, bars: readonly Candle[], timeframe: Timeframe | "" = "D", daily: Days | null = null): Line[] {
  const { kind, values: [a = 0, b = 0, c = 0] } = indicator;
  if (isAverage(indicator)) return [{ values: averageLine(indicator, bars, timeframe) ?? [], as: "main" }];
  if (isMore(kind)) return moreOf(kind, indicator.values, bars, timeframe, daily);
  const closes = bars.map((bar) => bar.close);
  const main = (values: Values): Line => ({ values, as: "main" });
  const side = (values: Values): Line => ({ values, as: "side" });
  switch (kind) {
    case "rsi": return [main(rsi(closes, a))];
    case "atr": return [main(atr(bars, a))];
    case "adr": return [main(daily ? onBars(adr(daily.days, a, b === 1), daily) : adr(bars, a, b === 1))];
    case "bands": {
      const { middle, over, under } = bands(closes, a, b);
      return [main(over), side(middle), main(under)];
    }
    case "macd": {
      const { line, signal, difference } = macd(closes, a, b, c);
      return [{ values: difference, as: "columns", name: "Difference" }, { ...main(line), name: "MACD" }, { ...side(signal), name: "Signal" }];
    }
    default: return [];
  }
}

/** What tells the lines of one indicator from each other, where there are several. Its names are the same for any bars. */
export function drawnAs(indicator: Indicator): string {
  if (!canDraw(indicator)) return "";
  const bars = [1, 2, 3].map((close) => ({ time: "", open: close, high: close + 1, low: close, close, volume: 1 }));
  const named = linesOf(indicator, bars, "").filter(({ name }) => name && name !== "Middle"), sides = named.filter(({ as }) => as === "side");
  if (!sides.length) return "";
  const styleOf = (line: Line) => (line.as === "columns" ? "Columns" : ["Solid", "Dashed", "Dotted"][sides.indexOf(line) + 1]!);
  return `${named.map((line) => `${styleOf(line)}: ${line.name}`).join(". ")}.`;
}
