// Whether prices are ones that a stock traded at, by the smallest step that prices move in.
import type { Bar, Split } from "./types.ts";

/** Days looked at, and how few different closes are too few to tell. */
const DAYS = 20, LEAST = 10;
/** So many of the closes are on a step where the stock traded at them: a few are of trades between two. On other shares it's half of them at most, and some by chance. */
const MOST = 0.9, FEW = 0.6;
/** From a dollar on prices go by the cent, below it by the hundredth of one. */
const stepOf = (price: number) => (price >= 1 ? 0.01 : 0.0001);
/** Our prices are rounded to the fourth place, so on other shares they are off by a part of a step. */
const isOnStep = (price: number) => {
  const steps = price / stepOf(price);
  return Math.abs(steps - Math.round(steps)) < 0.06;
};
const onSteps = (closes: readonly number[]) => closes.filter(isOnStep).length / closes.length;

/**
 * For days whose closes have to be multiplied by `by` to fit the next one, as after a split: whether they traded at the
 * multiplied prices. Then the shares are still the old ones, and the source has put the days on those of a split to come.
 * Where both could have been traded, it's taken for a split that has been.
 */
export function isAhead(bars: readonly Bar[], splits: readonly Split[], by: number): boolean {
  const since = splits.reduce((day, { date }) => (date > day ? date : day), "");
  const given = [...new Set(bars.filter((b) => b.time >= since && b.volume > 0).slice(-DAYS).map((b) => b.close))], put = given.map((x) => x * by);
  const isTraded = (closes: readonly number[]) => closes.length >= LEAST && onSteps(closes) >= MOST;
  if (isTraded(put) && onSteps(given) <= FEW) return true;
  // A close by the cent is on a step again wherever it becomes larger, or less than a dollar. Only the others tell anything then.
  return by <= 0.5 && isTraded(put.filter((x) => x >= 1));
}
