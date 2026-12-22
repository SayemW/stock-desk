// Ranks companies against each other on any figures.
import { ratingAt } from "./formulas.ts";

/** Each value's position among all of them, 0 for the lowest; ties share the middle of theirs. */
export function positions(values: readonly (readonly [symbol: string, value: number])[]): Map<string, number> {
  const sorted = [...values].sort((a, b) => a[1] - b[1]);
  const result = new Map<string, number>();
  for (let i = 0; i < sorted.length; ) {
    let end = i + 1;
    while (end < sorted.length && sorted[end]![1] === sorted[i]![1]) end++;
    const middle = (i + end - 1) / 2;
    for (; i < end; i++) result.set(sorted[i]![0], middle);
  }
  return result;
}

/** Rates each measure by itself, among the stocks that have it. A stock with no others to compare with has no rating. */
export function rankMetrics<K extends string>(
  rows: readonly (Record<K, number | null> & { symbol: string })[],
  keys: readonly K[],
) {
  const result = new Map<string, Record<K, number | null>>();
  for (const { symbol } of rows) {
    if (result.has(symbol)) throw new Error("Duplicate symbol " + symbol);
    result.set(symbol, Object.fromEntries(keys.map((key) => [key, null])) as Record<K, null>);
  }
  for (const key of keys) {
    const scores = rows.flatMap((row) => {
      const score: number | null = row[key];
      return score !== null && Number.isFinite(score) ? [[row.symbol, score] as const] : [];
    });
    if (scores.length < 2) continue;
    for (const [symbol, position] of positions(scores)) result.get(symbol)![key] = ratingAt(position, scores.length);
  }
  return result;
}

/** How many stocks have each rating. */
export function countRated<K extends string>(rows: Iterable<Record<K, number | null>>, keys: readonly K[]): Record<K, number> {
  const all = [...rows];
  return Object.fromEntries(keys.map((key) => [key, all.filter((row) => row[key] !== null).length])) as Record<K, number>;
}
