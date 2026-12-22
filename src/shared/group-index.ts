// A daily index for each industry group, and the groups' order by the strength of their indexes.
import { STRENGTH } from "./formulas.ts";
import { changesOver, placeSums } from "./strength.ts";
import type { ShareCount } from "./types.ts";

export interface Holding {
  /** The group's name; "" for a stock in none. */
  industry: string;
  /** Closes on the calendar's days, a missed day with the last one. */
  close: Float64Array;
  /** The first of those days with a price. */
  first: number;
  /** Its share counts, oldest first; without any it doesn't move the index. */
  counts: readonly ShareCount[];
  /** The part of them that this listing stands for, where a company has several. */
  part: number;
}

export interface GroupIndex {
  /** 1 on the first day. */
  value: Float64Array<ArrayBuffer>;
  /** How many stocks made up the change into each day. */
  stocks: Uint16Array;
}

/** A stock moves its group's index only from this price, in US dollars. */
const PRICE = 5;
/** An index of fewer stocks than this says too little about an industry. */
export const FEWEST = 3;

/**
 * The count known on each day, or the first one before that. Today's count would be wrong for the
 * past: one that has issued shares while its price collapsed would weigh more than all others.
 */
function sharesOn(counts: readonly ShareCount[], calendar: readonly string[]): Float64Array {
  let at = 0;
  return Float64Array.from(calendar, (day) => {
    while (at + 1 < counts.length && counts[at + 1]!.from <= day) at++;
    return counts[at]!.shares;
  });
}

/** Each day's change is the mean of the stocks', weighted by market value at the close before. */
export function groupIndexes(holdings: Iterable<Holding>, calendar: readonly string[]): Map<string, GroupIndex> {
  const days = calendar.length;
  const sums = new Map<string, { moved: Float64Array; weight: Float64Array; stocks: Uint16Array }>();
  for (const { industry, close, first, counts, part } of holdings) {
    if (!industry || !counts.length) continue;
    const shares = sharesOn(counts, calendar);
    let sum = sums.get(industry);
    if (!sum) sums.set(industry, sum = { moved: new Float64Array(days), weight: new Float64Array(days), stocks: new Uint16Array(days) });
    for (let day = first + 1; day < days; day++) {
      const before = close[day - 1]!;
      if (before < PRICE) continue;
      const held = part * shares[day - 1]!;
      sum.moved[day]! += held * (close[day]! - before);
      sum.weight[day]! += held * before;
      sum.stocks[day]!++;
    }
  }
  return new Map([...sums].map(([name, { moved, weight, stocks }]) => {
    const value = new Float64Array(days).fill(1);
    for (let day = 1; day < days; day++) value[day] = value[day - 1]! * (1 + (weight[day] ? moved[day]! / weight[day]! : 0));
    return [name, { value, stocks }];
  }));
}

/** The groups' names on a day, strongest first by the 6-month formula, each placed among the others. */
export function strongestGroups(indexes: ReadonlyMap<string, GroupIndex>, day: number): string[] {
  const rows = [...indexes].filter(([, { stocks }]) => stocks[day]! >= FEWEST).map(([key, { value }]) => ({
    key, ranked: true, placed: true, changes: changesOver({ close: value, first: 0 }, day, STRENGTH.months6),
  }));
  const sums = placeSums(rows, STRENGTH.months6);
  return rows.map((row) => row.key).sort((a, b) => sums.get(b)! - sums.get(a)! || a.localeCompare(b));
}

/** The index's change from one day to another, in percent; null before its first day, or with too few stocks to say. */
export function indexChange({ value, stocks }: GroupIndex, from: number, to: number): number | null {
  return from >= 0 && from < to && stocks[to]! >= FEWEST ? 100 * (value[to]! / value[from]! - 1) : null;
}
