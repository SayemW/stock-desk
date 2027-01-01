// Yahoo gives only the last days of some stocks for hours after a split. Where the split itself is listed, those days go on
// behind the ones that are stored, once these are on the new shares.
import { sessionBefore } from "./calendar.ts";
import type { Bar, History, Split } from "./types.ts";
import { isNearly, wholeShares } from "./volume.ts";
import { daysBetween } from "./periods.ts";
import { eachOnce, isSame } from "./yahoo-chart.ts";

/** What is stored of a stock's prices. */
export type Stored = Pick<History, "bars" | "splits" | "dividends">;
/** An answer with the stored days before its own: nothing older of the stock was seen. */
export interface Joined extends History { isJoined: true }

/** Yahoo lists one split on two days close together now and then, and a short answer may have the other one. */
const TWICE = 7;
const isOne = (a: Split, b: Split) => isNearly(a.ratio, b.ratio) && Math.abs(daysBetween(a.date, b.date)) <= TWICE;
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

/**
 * Whether the stored days are on the shares of a split already that comes only after `last`: Yahoo changes the old prices before its first bell
 * (`withAhead`). The close before the split's day is ours then, but for whole cents of the old shares, and the open is nearer to it as it is than on other shares.
 */
function isAlready(cut: History, stored: Stored, last: Bar, later: readonly Split[], before: number | null): boolean {
  const first = cut.bars.find((b) => b.time > last.time), common = cut.bars.find((b) => b.time === last.time), named = common?.close ?? before, by = sharesSince(later, last.time);
  return !!first && named !== null && later.every((s) => stored.splits.some((known) => isOne(known, s)))
    && (isSame(named, last.close) || isSame(named * by, last.close * by)) && !isOnNew(first, last, by, common);
}

/** The answer's days after `last`; null with one missing between, as it would be a change over two days. */
function daysAfter(cut: History, last: Bar): Bar[] | null {
  const now = cut.bars.filter((b) => b.time > last.time), [first] = now;
  return first && sessionBefore(first.time) !== last.time ? null : now;
}

/** The answer's days that go on from `last`: from a split later than it, or from that day itself where both sides know the split and have the same close. */
function daysOn(cut: History, stored: Stored, last: Bar, later: readonly Split[]): Bar[] | null {
  const now = daysAfter(cut, last), first = now?.[0], common = cut.bars.find((b) => b.time === last.time);
  if (!now) return null;
  if (later.length) return first && isOnNew(first, last, sharesSince(later, last.time), common) ? now : null;
  const newest = cut.splits.at(-1), isKnown = newest && daysBetween(cut.bars[0]!.time, newest.date) >= -TWICE && isIn(stored, last, newest);
  return isKnown && common && isSame(common.close, last.close) ? [common, ...now] : null;
}

/** Whether it's a price in whole cents: beside a finer one it's that one rounded. */
const isCents = (price: number) => Math.abs(price * 100 - Math.round(price * 100)) < 1e-3;

/**
 * `days` ending with the close that Yahoo names, on the new shares, if theirs is the same but for rounding. Closes can be in
 * whole cents of the old shares (`by` new ones for each), and 0.06 times 100 isn't yet the 6.38 that the day's change goes by.
 * By a ratio cut to three digits they are off as well, and so is a close among an answer's days (`isDays`): that takes no finer one's place.
 */
function endingWith(named: number, days: Bar[], by: number, isDays = false): Bar[] {
  const last = days.at(-1)!;
  if (isDays && isCents(named * by) && !isCents(last.close * by)) return days;
  if (!isSame(named * by, last.close * by) && (isDays || !isNearly(named, last.close))) return days;
  return days.with(-1, { ...last, high: Math.max(last.high, named), low: Math.min(last.low, named), close: named });
}

/** The stored days before the answer's own, where the first of these is the day of a split. `before`: the close before the answer's first day. */
function exactLast(days: Bar[], cut: History, before: number | null): Bar[] {
  const last = days.at(-1), by = last ? sharesSince(cut.splits, last.time) : 1;
  if (!last || by === 1) return days;
  const own = cut.bars.find((b) => b.time === last.time), named = own ? own.close : before;
  return named && (own || sessionBefore(cut.bars[0]!.time) === last.time) ? endingWith(named, days, by, !!own) : days;
}

/** Whether the latest day is that of a split and has the session before it: only then its change can be off by cents times the split. */
export function splitsOnLast({ bars, splits }: Pick<History, "bars" | "splits">): boolean {
  const day = bars.at(-1)?.time;
  return !!day && bars.at(-2)?.time === sessionBefore(day) && splits.some((s) => s.date === day);
}

/** Such days with the close before the latest one as Yahoo names it (`before`). It gives them whole with old closes in cents times the split, too. */
export const exactBefore = (bars: readonly Bar[], splits: readonly Split[], before: number): Bar[] =>
  [...endingWith(before, bars.slice(0, -1), sharesSince(splits, bars.at(-2)!.time)), bars.at(-1)!];

/**
 * The days of an answer that was cut short behind the stored ones; null where it isn't certain that both are on the same
 * shares. That takes a split that the answer lists: one later than the last stored day, by which the stored days are put on
 * the new shares, or one that both know, as on the evenings after. `before`: the close before the answer's first day, as it names it.
 */
export function joined(cut: History, stored: Stored, before: number | null = null): Joined | null {
  const had = stored.bars.filter((b) => !b.partial), last = had.at(-1), until = cut.bars.at(-1)?.time;
  if (!last || !until || cut.splits.some((s) => s.date > until)) return null;
  const unknown = cut.splits.filter((s) => s.date > last.time && !isIn(stored, last, s)), isDone = unknown.length > 0 && isAlready(cut, stored, last, unknown, before);
  const later = isDone ? [] : unknown, days = isDone ? daysAfter(cut, last) : daysOn(cut, stored, last, later);
  if (!days) return null;
  const from = days[0]!.time, old = stored.dividends?.filter((d) => !cut.dividends?.some((other) => other.date === d.date)).map((d) => ({ ...d, amount: d.amount / sharesSince(later, d.date) }));
  return {
    ...cut, isJoined: true, bars: [...exactLast(onNewShares(had, later).filter((b) => b.time < from), cut, before), ...days],
    splits: eachOnce([...stored.splits.filter((s) => !cut.splits.some((other) => other.date === s.date)), ...cut.splits].sort((a, b) => a.date.localeCompare(b.date))),
    dividends: old && [...old, ...cut.dividends ?? []].sort((a, b) => a.date.localeCompare(b.date)),
  };
}

/**
 * `all` with the days from before its first one that the chart had, on the shares of today: only two years are stored. The day
 * that both have says whether they are on the same shares; where it doesn't, `all` stays as it is.
 */
export function withFront(all: History, before: History | null): History {
  const from = all.bars[0]!, known = new Set(before?.splits.map((s) => s.date)), had = onNewShares(before?.bars ?? [], all.splits.filter((s) => !known.has(s.date)));
  const front = had.filter((b) => b.time < from.time), same = had.find((b) => b.time === from.time);
  if (!before || !front.length || !same || !isSame(same.close, from.close)) return all;
  const first = <T extends { date: string }>(older: readonly T[] = [], now: readonly T[] = []) => [...older.filter((o) => o.date < from.time && !now.some((n) => n.date === o.date)), ...now];
  return { ...all, bars: [...front, ...all.bars], splits: first(before.splits, all.splits), dividends: first(before.dividends, all.dividends) };
}
