// In the night before a split Yahoo puts a stock's old prices on the new shares, but lists the split only from the opening
// bell on, but for its longest answers. Until then only the stored prices tell of it. Without the split the figures would stay on the old shares.
import { sessionAfter } from "./calendar.ts";
import type { Stored } from "./cut-join.ts";
import { withoutKnown } from "./later-splits.ts";
import { splitSince } from "./live.ts";
import type { Bar, History, Split } from "./types.ts";
import { ODD } from "./volume.ts";
import { daysBetween } from "./periods.ts";

/** Days in common that are held against each other: the latest ones, and fewer than the least say nothing. */
const DAYS = 20, LEAST = 5;
/** A close of a few cents is rounded, so a single one can be off by this much. */
const ROUNDED = 0.05;
/** So many days after its first one a split may still not be listed. */
const LATE = 7;

/** How many of today's shares each one that `stored` was in has become, and the days that say so. The closes that both have must all have changed by one ratio; else it's 1. A spin-off changes them too, by less, so nothing smaller than nearly 2:1 counts. */
function sharesBy(bars: readonly Bar[], stored: readonly Bar[]): { ratio: number; from: string; until: string } {
  const had = new Map(stored.filter((b) => !b.partial).map((b) => [b.time, b.close]));
  const both = bars.filter((b) => !b.partial && had.has(b.time)).slice(-DAYS).map((b) => ({ time: b.time, before: had.get(b.time)!, now: b.close }));
  const sum = (key: "before" | "now") => both.reduce((total, b) => total + b[key], 0), by = sum("now") / sum("before"), from = both[0]?.time ?? "", until = both.at(-1)?.time ?? "";
  if (both.length < LEAST || !both.every((b) => Math.abs(b.now / b.before / by - 1) < ROUNDED)) return { ratio: 1, from, until };
  const split = splitSince(sum("before"), sum("now"));
  return { ratio: split >= ODD || split <= 1 / ODD ? 1 / split : 1, from, until };
}

/**
 * `all` with the split of the next session where its closes are on the shares of after it and it isn't listed. `day` is the latest
 * session that is over. One found by an earlier look stays until Yahoo lists it, for a week after it at most, or has the old prices again.
 */
export function withAhead(all: History, stored: Stored | null, day: string): History {
  if (!stored) return all;
  const { ratio, from, until } = sharesBy(all.bars, stored.bars), missing = withoutKnown(stored.splits.filter((s) => s.date > from), all.splits);
  if (ratio === 1) return { ...all, splits: [...all.splits, ...missing.filter((s) => daysBetween(s.date, day) <= LATE)] };
  const product = (splits: readonly Split[]) => splits.reduce((by, s) => by * s.ratio, 1);
  // The stored closes are on the shares of the stored splits, whether Yahoo lists them or not. What it lists since for later days explains its part.
  const rest = ratio * product(missing) / product(withoutKnown(all.splits, stored.splits).filter((s) => s.date > until));
  return Math.abs(Math.log(rest)) < Math.log(ODD) ? all : { ...all, splits: [...all.splits, { date: sessionAfter(day), ratio: rest }] };
}
