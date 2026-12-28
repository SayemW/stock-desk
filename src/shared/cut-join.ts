// Yahoo gives only the last days of some stocks for hours after a split. Where the split itself is listed, those days go on
// behind the ones that are stored, once these are on the new shares.
import { sessionBefore } from "./calendar.ts";
import type { Bar, History, Split } from "./types.ts";
import { wholeShares } from "./volume.ts";
import { daysBetween } from "./periods.ts";
import { eachOnce, isSame } from "./yahoo-chart.ts";

/** What is stored of a stock's prices. */
export type Stored = Pick<History, "bars" | "splits" | "dividends">;
/** An answer with the stored days before its own: nothing older of the stock was seen. */
export interface Joined extends History { isJoined: true }

/** Yahoo lists one split on two days close together now and then, and a short answer may have the other one. */
const TWICE = 7;
const isOne = (a: Split, b: Split) => a.ratio === b.ratio && Math.abs(daysBetween(a.date, b.date)) <= TWICE;
/** Whether the days up to `last` are on the shares of this split already. One listed ahead of its day may be stored beside days from before it. */
const isIn = (stored: Stored, last: Bar, split: Split) => stored.splits.some((s) => s.date <= last.time && isOne(s, split));

const round = (x: number) => Math.round(x * 10_000) / 10_000;
/** How many shares one of `day` has become by these splits. */
const sharesSince = (splits: readonly Split[], day: string) => splits.reduce((product, s) => (s.date > day ? product * s.ratio : product), 1);

/** The days on the shares of after `splits`, which none of them knows of yet. */
export const onNewShares = (bars: readonly Bar[], splits: readonly Split[]): Bar[] => bars.map((b) => {
  const by = sharesSince(splits, b.time);
  return by === 1 ? b : { ...b, open: round(b.open / by), high: round(b.high / by), low: round(b.low / by), close: round(b.close / by), volume: wholeShares(b.volume * by) };
});

/**
 * Whether the days from `first` on are on the new shares and `last` isn't yet. A day in common says so where it has the close that ours becomes.
 * Where it still has ours, or there is none, the open has to be nearer to that close than to ours, as such a stock can halve on the day.
 */
function isOnNew(first: Bar, last: Bar, by: number, common: Bar | undefined): boolean {
  if (common && isSame(common.close * by, last.close)) return true;
  const isNearer = Math.abs(Math.log(first.open * by / last.close)) < Math.abs(Math.log(first.open / last.close));
  return isNearer && (!common || isSame(common.close, last.close));
}

/** The answer's days that go on from `last`: from a split later than it, or from that day itself where both sides know the split and have the same close. */
function daysOn(cut: History, stored: Stored, last: Bar, later: readonly Split[]): Bar[] | null {
  const now = cut.bars.filter((b) => b.time > last.time), [first] = now, common = cut.bars.find((b) => b.time === last.time);
  // With a day missing between, it would be a change over two days.
  if (first && sessionBefore(first.time) !== last.time) return null;
  if (later.length) return first && isOnNew(first, last, sharesSince(later, last.time), common) ? now : null;
  const newest = cut.splits.at(-1), isKnown = newest && daysBetween(cut.bars[0]!.time, newest.date) >= -TWICE && isIn(stored, last, newest);
  return isKnown && common && isSame(common.close, last.close) ? [common, ...now] : null;
}

/**
 * The stored days with the close of the last one as Yahoo names it on the new shares, where ours is the same
 * rounded: stored closes can be in whole cents, and 0.06 times 100 isn't yet the 6.38 that the day's change goes by.
 */
function exactLast(days: Bar[], before: number | null, by: number): Bar[] {
  const last = days.at(-1);
  if (!last || !before || !isSame(before * by, last.close * by)) return days;
  return days.with(-1, { ...last, high: Math.max(last.high, before), low: Math.min(last.low, before), close: before });
}

/**
 * The days of an answer that was cut short behind the stored ones; null where it isn't certain that both are on the same
 * shares. That takes a split that the answer lists: one later than the last stored day, by which the stored days are put on
 * the new shares, or one that both know, as on the evenings after. `before`: the close before the answer's first day, as it names it.
 */
export function joined(cut: History, stored: Stored, before: number | null = null): Joined | null {
  const had = stored.bars.filter((b) => !b.partial), last = had.at(-1), until = cut.bars.at(-1)?.time;
  if (!last || !until || cut.splits.some((s) => s.date > until)) return null;
  const later = cut.splits.filter((s) => s.date > last.time && !isIn(stored, last, s)), days = daysOn(cut, stored, last, later);
  if (!days) return null;
  const from = days[0]!.time, old = stored.dividends?.filter((d) => !cut.dividends?.some((other) => other.date === d.date)).map((d) => ({ ...d, amount: d.amount / sharesSince(later, d.date) }));
  // Its own day of the session before, or else the close that it names before its first day.
  const front = onNewShares(had, later).filter((b) => b.time < from), named = from === cut.bars[0]!.time ? before : cut.bars.find((b) => b.time === last.time)?.close ?? null;
  return {
    ...cut, isJoined: true, bars: [...(later.length ? exactLast(front, named, sharesSince(later, last.time)) : front), ...days],
    splits: eachOnce([...stored.splits.filter((s) => !cut.splits.some((other) => other.date === s.date)), ...cut.splits].sort((a, b) => a.date.localeCompare(b.date))),
    dividends: old && [...old, ...cut.dividends ?? []].sort((a, b) => a.date.localeCompare(b.date)),
  };
}
