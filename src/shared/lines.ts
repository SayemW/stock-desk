// The lines on the chart: how they are kept, and the 50- and 200-day averages, which everybody has at first. All else
// is in indicators.ts, which is only loaded for who has another line, or opens their menu.
import type { KindName } from "./indicators.ts";
import { sma, type Timeframe } from "./series.ts";

export type Values = (number | null)[];
export interface Candle { open?: number; high: number; low: number; close: number; partial?: boolean }
/** What an indicator draws: its own line first, and those beside it. */
export interface Line { values: Values; as: "main" | "side" | "columns" }

export interface Indicator {
  kind: KindName;
  /** One for each of the kind's inputs. */
  values: number[];
  /** Its place among the lines, and the colour that goes with it, for as long as it's there. */
  color: number;
  /** It stands in a strip of its own under the prices. */
  strip?: true;
  /** A colour chosen for it. */
  paint?: string;
  /** How thick its lines are; thin if it isn't there. */
  width?: 2 | 3 | undefined;
}

/** The kinds a moving average can be of: they have the same settings, which are its length, the price, and whether it counts days. */
export const AVERAGES: readonly KindName[] = ["sma", "ema"];
export const isAverage = ({ kind }: Pick<Indicator, "kind">) => AVERAGES.includes(kind);

/** On from the start, in places of their own. */
export const READY: readonly Indicator[] = [50, 200].map((length, i) => ({ kind: "sma", values: [length, 0, 1], color: 6 + i }));
/** The places of all others. */
export const PLACES = [0, 1, 2, 3, 4, 5, 8, 9];

/** Says that a list has all lines in it. One from before the averages could be taken off has it not, and gets them. */
const ALL = "all";
export const keptForm = (chosen: readonly Indicator[]): object[] => [{ kind: ALL }, ...chosen];
/** Those in an old list that have a strip: it didn't say so. */
const STRIPS = ["rsi", "macd", "atr"];

/** One of a kept list at a place, or null for what isn't a line. */
function readOne({ kind, values, strip, paint, width }: Partial<Indicator>, color: number): Indicator | null {
  if (typeof kind !== "string" || !Array.isArray(values) || !values.length || !values.every(Number.isFinite)) return null;
  return {
    kind, values: isAverage({ kind }) ? [...values, 0, 0].slice(0, 3) : values, color,
    ...((strip || STRIPS.includes(kind)) && { strip: true }), ...(/^#[0-9a-f]{6}$/i.test(String(paint)) && { paint }), ...((width === 2 || width === 3) && { width }),
  };
}

/** The lines kept from an earlier visit. Whether a kind and its numbers are right shows when it's worked out. */
export function readIndicators(text: string | null): Indicator[] {
  let saved: unknown = null;
  try {
    saved = JSON.parse(text ?? "null");
  } catch { /* Nothing chosen, then. */ }
  const list = Array.isArray(saved) ? (saved as (Partial<Indicator> | null)[]).map((i) => i ?? {}) : [];
  const isWhole = (list[0]?.kind as string) === ALL, chosen: Indicator[] = isWhole ? [] : [...READY];
  for (const one of list) {
    const free = [...PLACES, ...READY.map((ready) => ready.color)].filter((place) => chosen.every((c) => c.color !== place));
    const next = free.length ? readOne(one, isWhole && free.includes(one.color!) ? one.color! : free[0]!) : null;
    if (next) chosen.push(next);
  }
  return chosen;
}

/** Days in a bar. */
const DAYS = { D: 1, W: 5, M: 20 };
/**
 * How many bars an average goes over: "" for minutes. One that counts days is as long in weeks and months; under
 * four bars it's none. Within the day they are bars, and no more than 100 of them.
 */
export function barsOf({ values: [length = 0, , days] }: Indicator, timeframe: Timeframe | ""): number | null {
  if (!days || timeframe === "D") return length;
  const bars = timeframe ? Math.round(length / DAYS[timeframe]) : length;
  return timeframe ? (bars < 4 ? null : bars) : bars > 100 ? null : bars;
}

/** The 50- and 200-day averages as they are from the start, of whatever length: all that is drawn without indicators.ts. */
export const isPlain = ({ kind, values }: Indicator) => kind === "sma" && !values[1] && values[2] === 1;
export const plainLine = (indicator: Indicator, bars: readonly Candle[], timeframe: Timeframe | ""): Line => {
  const length = barsOf(indicator, timeframe);
  return { values: length === null ? [] : sma(bars.map((bar) => bar.close), length), as: "main" };
};
export const plainLabel = (indicator: Indicator, timeframe: Timeframe | "") => `${barsOf(indicator, timeframe) ?? indicator.values[0]} avg`;
