// What changed between two sets of ratings.

/** Each stock's ratings by name; null where it has none. */
export type Saved = Record<string, Record<string, number | null>>;

export interface Change {
  rating: string;
  /** Stocks rated both times, and how many of those moved. */
  both: number;
  moved: number;
  /** The mean size of the move, over all rated both times. */
  mean: number;
  gained: number;
  lost: number;
  biggest: { symbol: string; from: number; to: number }[];
}

export function ratingChanges(before: Saved, after: Saved, show = 5): Change[] {
  const names = new Set([...Object.values(before), ...Object.values(after)].flatMap(Object.keys));
  const symbols = [...new Set([...Object.keys(before), ...Object.keys(after)])];
  return [...names].map((rating) => {
    const pairs = symbols.map((symbol) => ({ symbol, from: before[symbol]?.[rating] ?? null, to: after[symbol]?.[rating] ?? null }));
    const both = pairs.filter((p): p is Change["biggest"][number] => p.from !== null && p.to !== null);
    const size = (p: { from: number; to: number }) => Math.abs(p.to - p.from);
    const moved = both.filter((p) => size(p) > 0).sort((a, b) => size(b) - size(a) || a.symbol.localeCompare(b.symbol));
    return {
      rating,
      both: both.length,
      moved: moved.length,
      mean: both.length ? moved.reduce((sum, p) => sum + size(p), 0) / both.length : 0,
      gained: pairs.filter((p) => p.from === null && p.to !== null).length,
      lost: pairs.filter((p) => p.from !== null && p.to === null).length,
      biggest: moved.slice(0, show),
    };
  });
}
