// The market as a whole: heavy selling in an index, and how many stocks are going along.
import type { Bar, Breadth } from "./types.ts";

export const INDEXES = [
  { symbol: "^GSPC", name: "S&P 500", volume: true },
  { symbol: "^IXIC", name: "Nasdaq Composite", volume: true },
  // Their volume isn't the trading in their members, so heavy selling isn't counted.
  { symbol: "^DJI", name: "Dow Jones Industrial", volume: false },
  { symbol: "^RUT", name: "Russell 2000", volume: false },
];

/** A day counts when the index falls at least this much on more volume than the day before. */
const FALL = 0.002;
/** It stops counting after this many sessions, */
const SESSIONS = 25;
/** or once the index has closed this far above that day's close. */
const RALLY = 0.05;

/** The days of heavy selling that still count at the last bar, oldest first. */
export function sellingDays(bars: Bar[]): string[] {
  const out: string[] = [];
  let since = -Infinity; // the highest close after the day being looked at
  for (let i = bars.length - 1; i >= Math.max(1, bars.length - SESSIONS); i--) {
    const day = bars[i]!;
    const before = bars[i - 1]!;
    if (day.close <= before.close * (1 - FALL) && day.volume > before.volume && since < day.close * (1 + RALLY)) out.push(day.time);
    since = Math.max(since, day.close);
  }
  return out.reverse();
}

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

/** Counts, for each of the latest sessions, where every stock stood; one stock at a time. */
export function breadthBuilder() {
  const days = new Map<string, Count>();
  return {
    add(bars: Bar[]) {
      let sum50 = 0;
      let sum200 = 0;
      // Indexes of bars that can still be the highest high or lowest low of a year.
      const highs: number[] = [];
      const lows: number[] = [];
      for (let i = 0; i < bars.length; i++) {
        const bar = bars[i]!;
        sum50 += bar.close - (i >= 50 ? bars[i - 50]!.close : 0);
        sum200 += bar.close - (i >= 200 ? bars[i - 200]!.close : 0);
        // The year before this bar, not counting it.
        while (highs.length && highs[0]! < i - YEAR) highs.shift();
        while (lows.length && lows[0]! < i - YEAR) lows.shift();
        if (i >= bars.length - YEAR) {
          let day = days.get(bar.time);
          if (!day) days.set(bar.time, (day = { stocks: 0, above50: 0, of50: 0, above200: 0, of200: 0, up: 0, down: 0, highs: 0, lows: 0, ofYear: 0 }));
          day.stocks++;
          if (i >= 49) {
            day.of50++;
            if (bar.close > sum50 / 50) day.above50++;
          }
          if (i >= 199) {
            day.of200++;
            if (bar.close > sum200 / 200) day.above200++;
          }
          if (i > 0 && bar.close > bars[i - 1]!.close) day.up++;
          if (i > 0 && bar.close < bars[i - 1]!.close) day.down++;
          if (i >= YEAR) {
            day.ofYear++;
            if (bar.high > bars[highs[0]!]!.high) day.highs++;
            if (bar.low < bars[lows[0]!]!.low) day.lows++;
          }
        }
        while (highs.length && bars[highs.at(-1)!]!.high <= bar.high) highs.pop();
        while (lows.length && bars[lows.at(-1)!]!.low >= bar.low) lows.pop();
        highs.push(i);
        lows.push(i);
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
