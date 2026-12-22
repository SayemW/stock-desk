// Ranks companies against each other on any figures.
import { countBelow, placesScore, ratingAt } from "./formulas.ts";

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

/** Each one's place from 0 to 1 among all that have a figure, higher being better; null without one. Those in `asIs` are places already. */
export function placesAmong<K extends string>(rows: ReadonlyMap<string, Record<K, number | null>>, parts: readonly K[], asIs: readonly K[] = []): Map<string, Record<K, number | null>> {
  const places = new Map([...rows].map(([symbol, row]) => [symbol, Object.fromEntries(parts.map((part) => [part, asIs.includes(part) ? row[part] : null])) as Record<K, number | null>]));
  for (const part of parts) {
    if (asIs.includes(part)) continue;
    const values = [...rows].flatMap(([symbol, row]) => {
      const value: number | null = row[part];
      return value === null || !Number.isFinite(value) ? [] : [[symbol, value] as const];
    });
    const last = values.length - 1;
    for (const [symbol, position] of positions(values)) places.get(symbol)![part] = last ? position / last : 0.5;
  }
  return places;
}

/** Each one's score by its places; those with no figure at all are left out. */
export function scoresByPlace<K extends string>(rows: ReadonlyMap<string, Record<K, number | null>>, weights: Record<K, number>,
  missing?: Partial<Record<K, number>>, asIs?: readonly K[]): Map<string, number> {
  return new Map([...placesAmong(rows, Object.keys(weights) as K[], asIs)].flatMap(([symbol, own]) => {
    const score = placesScore(own, weights, missing);
    return score === null ? [] : [[symbol, score] as const];
  }));
}

/** What `grade` makes of each score, from how many of all the scores are below it; nothing without others to compare with. */
export function gradeScores<T>(scores: ReadonlyMap<string, number>, grade: (below: number, count: number) => T): Map<string, T> {
  const sorted = Float64Array.from(scores.values()).sort();
  return sorted.length < 2 ? new Map() : new Map([...scores].map(([symbol, score]) => [symbol, grade(countBelow(sorted, score), sorted.length)]));
}

/** How many stocks have each rating. */
export function countRated<K extends string, V = number>(rows: Iterable<Record<K, V | null>>, keys: readonly K[]): Record<K, number> {
  const all = [...rows];
  return Object.fromEntries(keys.map((key) => [key, all.filter((row) => row[key] !== null).length])) as Record<K, number>;
}
