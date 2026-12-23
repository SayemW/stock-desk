// The market as a whole: heavy selling in an index, and how many stocks are going along.
import { isHalfDay } from "./calendar.ts";
import { priceFigures } from "./series.ts";
import type { Bar, Breadth } from "./types.ts";

/** `needed`: without its newest day there is no night. One that isn't may end a day earlier, and then says so. */
export const INDEXES = [
  { symbol: "^GSPC", name: "S&P 500", volume: true, needed: true },
  { symbol: "^IXIC", name: "Nasdaq Composite", volume: true, needed: true },
  // Their volume isn't the trading in their members, so heavy selling isn't counted.
  { symbol: "^DJI", name: "Dow Jones Industrial", volume: false, needed: false },
  { symbol: "^RUT", name: "Russell 2000", volume: false, needed: false },
];

/** An index's figures for a list. Where it has no price of `day` yet, its last change isn't that day's and is left out. */
export function indexFigures(bars: Bar[], day: string) {
  const figures = priceFigures(bars);
  return bars.at(-1)!.time < day ? { ...figures, change: null, volumeVsAverage: null } : figures;
}

/** A day counts when the index falls at least this much on more volume than the day before. */
const FALL = 0.002;
/** It stops counting after this many sessions, */
const SESSIONS = 25;
/** or once the index has closed this far above that day's close. */
const RALLY = 0.05;

const isFall = (day: Bar, before: Bar) => day.close <= before.close * (1 - FALL);

/** The falls that still matter at the last bar, oldest first, each with the day before it. */
function falls(bars: readonly Bar[]): [day: Bar, before: Bar][] {
  const out: [Bar, Bar][] = [];
  let since = -Infinity; // the highest close after the day being looked at
  for (let i = bars.length - 1; i >= Math.max(1, bars.length - SESSIONS); i--) {
    const day = bars[i]!;
    const before = bars[i - 1]!;
    if (isFall(day, before) && since < day.close * (1 + RALLY)) out.push([day, before]);
    since = Math.max(since, day.close);
  }
  return out.reverse();
}

/** A day of an index that Yahoo lost has a volume of 0: it isn't known (see lost-day.ts). */
const isKnown = ([day, before]: [Bar, Bar]) => day.volume > 0 && before.volume > 0;

/** The days of heavy selling that still count at the last bar, oldest first. */
export const sellingDays = (bars: readonly Bar[]): string[] =>
  falls(bars).filter((fall) => isKnown(fall) && fall[0].volume > fall[1].volume).map(([day]) => day.time);

/** Sessions that say what volume is usual, and the share of it below which a day's isn't whole yet. */
const USUAL = 20, WHOLE = 0.6;

/** In the evening Yahoo may give an index about half of the newest day's volume, and the rest by the next day. */
function isHalfGiven(bars: readonly Bar[], [day, before]: [Bar, Bar]): boolean {
  if (day !== bars.at(-1) || day.volume > before.volume || isHalfDay(day.time)) return false;
  const usual = bars.slice(-1 - USUAL, -1).map((b) => b.volume).sort((a, b) => a - b);
  return day.volume < WHOLE * usual[Math.floor(usual.length / 2)]!;
}

/** The falls whose volume can't tell whether they were heavy selling, oldest first. Not the day still traded. */
export const unknownDays = (bars: readonly Bar[]): string[] =>
  falls(bars).filter((fall) => !fall[0].partial && (!isKnown(fall) || isHalfGiven(bars, fall))).map(([day]) => day.time);

/** About a year of sessions. */
const YEAR = 252;

interface Count {
  /** Stocks with a bar on this day, however short their history. */
  stocks: number;
  above50: number;
  of50: number;
  above200: number;
  of200: number;
  up: number;
  down: number;
  highs: number;
  lows: number;
  /** Stocks with a year of bars before this day. */
  ofYear: number;
}

const noStocks = (): Count => ({ stocks: 0, above50: 0, of50: 0, above200: 0, of200: 0, up: 0, down: 0, highs: 0, lows: 0, ofYear: 0 });

/** The mean of the `length` closes up to each bar, asked for one bar after another; null until there are that many. */
function runningMean(bars: readonly Bar[], length: number) {
  let sum = 0;
  return (i: number): number | null => {
    sum += bars[i]!.close - (i >= length ? bars[i - length]!.close : 0);
    return i >= length - 1 ? sum / length : null;
  };
}

/** The highest of the `length` values before each one, asked for one after another; -Infinity before the first. */
function highestBefore(values: readonly number[], length: number) {
  // Places of values that can still be the highest, the highest first, from `first` on.
  const best = new Int32Array(values.length);
  let first = 0, end = 0;
  return (i: number): number => {
    while (first < end && best[first]! < i - length) first++;
    const highest = first < end ? values[best[first]!]! : -Infinity;
    while (end > first && values[best[end - 1]!]! <= values[i]!) end--;
    best[end++] = i;
    return highest;
  };
}

/** Where a stock stood on a day: its averages, and the high and low of the year before, null where it is too new. */
interface Standing { of50: number | null; of200: number | null; high: number | null; low: number | null }

/** Adds one stock on the day of bar `i`. */
function count(day: Count, bars: readonly Bar[], i: number, { of50, of200, high, low }: Standing) {
  const bar = bars[i]!, before = bars[i - 1] ?? bar;
  day.stocks++;
  if (of50 !== null) {
    day.of50++;
    if (bar.close > of50) day.above50++;
  }
  if (of200 !== null) {
    day.of200++;
    if (bar.close > of200) day.above200++;
  }
  if (bar.close > before.close) day.up++;
  if (bar.close < before.close) day.down++;
  if (high !== null && low !== null) {
    day.ofYear++;
    if (bar.high > high) day.highs++;
    if (bar.low < low) day.lows++;
  }
}

/** Counts, for each of the latest sessions, where every stock stood; one stock at a time. */
export function breadthBuilder() {
  const days = new Map<string, Count>();
  return {
    add(bars: Bar[]) {
      const mean50 = runningMean(bars, 50), mean200 = runningMean(bars, 200);
      const highest = highestBefore(bars.map((b) => b.high), YEAR);
      // The lowest low is the highest of the lows turned upside down.
      const lowest = highestBefore(bars.map((b) => -b.low), YEAR);
      for (let i = 0; i < bars.length; i++) {
        const of50 = mean50(i), of200 = mean200(i), high = highest(i), low = -lowest(i);
        if (i < bars.length - YEAR) continue;
        const { time } = bars[i]!;
        let day = days.get(time);
        if (!day) days.set(time, (day = noStocks()));
        count(day, bars, i, { of50, of200, high: i >= YEAR ? high : null, low: i >= YEAR ? low : null });
      }
    },
    finish(): Breadth[] {
      // A date that only a few stocks have says nothing about the market.
      const most = Math.max(0, ...[...days.values()].map((d) => d.stocks));
      const share = (n: number, of: number) => (of ? (n / of) * 100 : null);
      return [...days]
        .filter(([, d]) => d.of50 > 0 && d.stocks >= most / 2)
        .sort(([a], [b]) => a.localeCompare(b))
        .slice(-YEAR)
        .map(([date, d]) => ({
          date,
          above50: share(d.above50, d.of50),
          above200: share(d.above200, d.of200),
          up: d.up,
          down: d.down,
          // Too few bars to know a year's high or low is not the same as none.
          highs: d.ofYear ? d.highs : null,
          lows: d.ofYear ? d.lows : null,
          stocks: d.stocks,
        }));
    },
  };
}
