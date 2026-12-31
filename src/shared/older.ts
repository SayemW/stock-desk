// Putting a stock's older prices before the recent ones, which come from another place and on another night.
import type { Bar, History } from "./types.ts";
import { wholeShares } from "./volume.ts";

/** So far apart, as a part, may the two be on the same day and still be the same prices: they're rounded, and corrected now and then. */
const CLOSE = 0.002;
/** Days that both have, from the first one, to see by how much they differ. */
const COMPARED = 20;

const scaled = (bar: Bar, by: number): Bar => ({
  ...bar, open: bar.open * by, high: bar.high * by, low: bar.low * by, close: bar.close * by, volume: wholeShares(bar.volume / by),
});

/** What the recent prices are to the older ones, on the days both have: 1 where they agree, and another number after a split. Null where it changes from day to day. */
function ratio(recent: readonly Bar[], whole: ReadonlyMap<string, Bar>): number | null {
  const found = recent.slice(0, COMPARED).flatMap((bar) => {
    const same = whole.get(bar.time);
    return same && same.close > 0 && bar.close > 0 ? [bar.close / same.close] : [];
  });
  if (!found.length) return null;
  const by = found.toSorted((a, b) => a - b)[found.length >> 1]!;
  if (found.some((one) => Math.abs(one / by - 1) > CLOSE)) return null;
  return Math.abs(by - 1) <= CLOSE ? 1 : by;
}

/** `newer` with everything `whole` has from before it. Where the two don't go together, only the recent prices, or a split would look like a crash. */
export function withOlder(newer: History, whole: History): History {
  const recent = { ...newer };
  delete recent.older;
  const first = recent.bars[0]?.time;
  const by = ratio(recent.bars, new Map(whole.bars.map((bar) => [bar.time, bar])));
  if (first === undefined || by === null) return recent;
  const before = whole.bars.filter((bar) => bar.time < first);
  return {
    ...recent,
    bars: [...(by === 1 ? before : before.map((bar) => scaled(bar, by))), ...recent.bars],
    splits: [...whole.splits.filter((split) => split.date < first), ...recent.splits.filter((split) => split.date >= first)],
  };
}
