// The short forms in which bars and tables are kept in files. Zipped, two years of a stock's bars take
// 4 KB instead of 8. What is read back is what was written, prices to a ten-thousandth of a dollar.
import { percentKept, plainKept } from "./kept-digits.ts";
import { parseKey } from "./measures.ts";
import { officialKey, shownKey, type Value } from "./measure-types.ts";
import type { Bar } from "./types.ts";

const DAY = 86_400_000;
/** Yahoo's prices are kept to four decimals. */
const PARTS = 10_000;

/** A stock's bars as lists of whole numbers, which are small, and alike from one stock to the next. */
export interface ShortBars {
  /** The first day; the others follow as how many days later each is than the one before. */
  first: string;
  later: number[];
  /** The first close, then each one's change, in ten-thousandths. */
  close: number[];
  /** The others as their distance from the same day's close. */
  open: number[];
  high: number[];
  low: number[];
  volume: number[];
  /** The last day was still trading. */
  partial?: true;
}

const steps = (list: readonly number[]) => list.map((value, i) => (i ? value - list[i - 1]! : value));

export function shortBars(bars: readonly Bar[]): ShortBars {
  const parts = (key: "open" | "high" | "low" | "close") => bars.map((b) => Math.round(b[key] * PARTS));
  const close = parts("close"), from = (key: "open" | "high" | "low") => parts(key).map((value, i) => value - close[i]!);
  return {
    first: bars[0]?.time ?? "",
    later: steps(bars.map((b) => Date.parse(b.time) / DAY)).slice(1),
    close: steps(close), open: from("open"), high: from("high"), low: from("low"),
    volume: bars.map((b) => b.volume),
    ...(bars.at(-1)?.partial && { partial: true }),
  };
}

export function readBars({ first, later, close, open, high, low, volume, partial }: ShortBars): Bar[] {
  let day = Date.parse(first), at = 0;
  const bars = close.map((change, i): Bar => {
    if (i) day += later[i - 1]! * DAY;
    at += change;
    return {
      time: new Date(day).toISOString().slice(0, 10),
      open: (at + open[i]!) / PARTS, high: (at + high[i]!) / PARTS, low: (at + low[i]!) / PARTS, close: at / PARTS, volume: volume[i]!,
    };
  });
  if (partial) bars.at(-1)!.partial = true;
  return bars;
}

/** What screens, tables and reports read: a list for each key, in the order of the symbols. */
export interface Table {
  asOf: string;
  updated: string;
  symbols: string[];
  names: string[];
  /** By a measure's id, or "id:n:unit" for one with a period. */
  columns: Record<string, Value[]>;
}

/** Texts are listed once, with each stock's place in that list; flags are 1 and 0; and what is mostly like another column of the file has only the places where it isn't. */
type ShortColumn = (number | null)[] | { like: string; but: [i: number, value: Value][] } | { flags: (0 | 1 | null)[] } | { texts: string[]; at: (number | null)[] };
export interface ShortTable extends Omit<Table, "columns"> {
  columns: Record<string, ShortColumn>;
}

const decimals = (n: number) => (value: number) => Number(value.toFixed(n));
const digits = (n: number) => (value: number) => Number(value.toPrecision(n));
/** No more of a number than the page can show. What only the writing needs is marked, so that the page leaves it out. */
const SHOWN = { "%": percentKept, x: plainKept, $: /* @__PURE__ */ digits(5), shares: /* @__PURE__ */ digits(5) };

/** Whether somebody may well type this as a screen's limit: 1.5, 20 or 125, but not 1.37. */
const isRound = (value: number) => Number(value.toPrecision(Math.abs(value) < 100 ? 2 : 3)) === value;

/** 19.997 written as 20 would pass "at least 20". Where rounding ends on such a number, as many digits more are kept as tell the two apart. */
const clear = (round: (value: number) => number) => (value: number) => {
  let written = round(value);
  for (let n = 4; written !== value && isRound(written) && n <= 15; n++) written = digits(n)(value);
  return written;
};

/** Of the days before today: what is worked out from them is shown with five digits at most. */
const SUMS = new Set(["beforeRanges", "beforeAverage", "beforeVolume", "beforeDollars", "beforeUp", "beforeDown"]);

function rounding(key: string): (value: number) => number {
  const measure = parseKey(shownKey(key))?.measure;
  if (SUMS.has(key)) return digits(6);
  // A price is what everything about today is worked out from.
  if (!measure || measure.id === "price") return decimals(4);
  return clear(measure.unit ? SHOWN[measure.unit] : plainKept);
}

/** One measure's value as a file has it. */
export const written = (key: string, value: Value): Value => (typeof value === "number" ? rounding(key)(value) : value);

function shortColumn(key: string, values: readonly Value[]): ShortColumn {
  const kind = typeof values.find((v) => v !== null);
  if (kind === "boolean") return { flags: values.map((v) => (v === null ? null : v ? 1 : 0)) };
  if (kind === "string") {
    const texts = [...new Set(values.filter((v) => v !== null))] as string[], places = new Map(texts.map((text, i) => [text, i]));
    return { texts, at: values.map((v) => (v === null ? null : places.get(v as string)!)) };
  }
  const round = rounding(key);
  return values.map((v) => (v === null ? null : round(v as number)));
}

export const shortTable = (table: Table): ShortTable =>
  ({ ...table, columns: Object.fromEntries(Object.entries(table.columns).map(([key, values]) => [key, shortColumn(key, values)])) });

/** The official values beside those that are `shown` for `key`, or nothing where no stock has one of its own. */
export function officialColumn(key: string, shown: readonly Value[], official: readonly (Value | undefined)[]): Record<string, ShortColumn> {
  const but = official.flatMap((v, i): [number, Value][] => (v === undefined || written(key, v) === written(key, shown[i]!) ? [] : [[i, written(key, v)]]));
  return but.length ? { [officialKey(key)]: { like: key, but } } : {};
}

function readColumn(column: ShortColumn, all: ShortTable["columns"]): Value[] {
  if (Array.isArray(column)) return column;
  if ("like" in column) {
    const values = [...readColumn(all[column.like]!, all)];
    for (const [i, value] of column.but) values[i] = value;
    return values;
  }
  if ("flags" in column) return column.flags.map((flag) => (flag === null ? null : flag === 1));
  return column.at.map((place) => (place === null ? null : column.texts[place]!));
}

export const readTable = (short: ShortTable): Table =>
  ({ ...short, columns: Object.fromEntries(Object.entries(short.columns).map(([key, column]) => [key, readColumn(column, short.columns)])) });
