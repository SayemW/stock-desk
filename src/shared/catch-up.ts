// What stored daily prices lack, by the calendar, and what to ask for so that they are whole again. Neither storage nor
// network is in here: whoever fetches brings both, and its own limits.
import { isSession, lastClosedSession, newYork, OPENS, sessionBefore } from "./calendar.ts";
import type { SparkDay } from "./spark.ts";
import type { Bar, History } from "./types.ts";
import { daysAfter, daysBetween } from "./periods.ts";
import { KEPT } from "./past-day.ts";
import { hasVolume } from "./volume.ts";
import { isSame } from "./yahoo-chart.ts";

/** From three in New York the next morning on the source has all of a day's volume. */
const MENDED = 3 * 3_600_000;
/** The latest session whose volumes are final. Those of an evening can still change. */
export const mendedSession = (now: number) => sessionBefore(newYork(now - MENDED).day);

/** Sessions that the answer for a month surely reaches. */
const MONTH = 18;

/** The first days may have come without a trade, or on another date by the source's clock. */
const LATE = 10;
/** So many days fewer than are kept don't say that the front is missing: the source loses one here and there, and a rehearsal takes the last one off. */
const FEW = 10;
/** Whether days are missing at the front: clearly fewer are there than are kept, and the oldest comes well after the first day of trading. */
export const isCut = (bars: readonly { time: string }[], firstTrade: string | null | undefined): boolean =>
  !!firstTrade && bars.length > 0 && bars.length < KEPT - FEW && daysBetween(firstTrade, bars[0]!.time) > LATE;

/** So many sessions before the latest one a stock with its days has, also one that Yahoo has no older ones of for good. */
const WEEK = 5;
/**
 * Whether Yahoo gave only the last days of a stock and lists no split since the week before, as it does from the evening before
 * one on, a day or two early at times. `day`: the latest session that is over.
 */
export function isEve({ bars, splits, firstTradeDate }: Pick<History, "bars" | "splits" | "firstTradeDate">, day: string): boolean {
  if (!isCut(bars, firstTradeDate)) return false;
  const week = lastSessions(day, WEEK + 1), had = new Set(bars.map((b) => b.time));
  return !week.every((d) => had.has(d)) && !splits.some((s) => s.date >= week[0]!);
}

/**
 * Whether what is `stored` of a stock has the days that a cut answer lacks, and is of these days itself. Yahoo has no more of some for
 * good: such a stock has none stored either, or would keep its old price for ever.
 */
export const hasOlder = (stored: readonly { time: string }[], bars: readonly { time: string }[]): boolean =>
  stored.length > 0 && bars.length > 0 && daysBetween(stored[0]!.time, bars[0]!.time) > LATE && daysBetween(stored.at(-1)!.time, bars.at(-1)!.time) <= LATE;

/** What one stock lacks. */
export interface Lack {
  /** Sessions after its last whole day; Infinity where a month doesn't reach that day. */
  behind: number;
  /** Sessions before that which are missing, or whose volume isn't known. */
  gaps: string[];
}

/** The last sessions up to `due`, oldest first. */
export function lastSessions(due: string, count = MONTH): string[] {
  const days = [due];
  while (days.length < count) days.unshift(sessionBefore(days[0]!));
  return days;
}

/**
 * What `bars` lack up to the last of `sessions`; null for nothing. A day without its open isn't a gap: the round brings that.
 * One by its hours has no volume and stays a gap, so a lost day still counts as lost (`lostDays`) once half of the stocks have it filled in.
 */
export function lackOf(bars: readonly Bar[], sessions: readonly string[]): Lack | null {
  const due = sessions.at(-1)!, last = bars.findLast((b) => !b.partial && b.time <= due);
  if (!last || last.time < sessions[0]!) return { behind: Infinity, gaps: [] };
  const had = new Map(bars.slice(-2 * sessions.length).map((b) => [b.time, b]));
  // Before its first day of trading nothing is missing.
  const gaps = sessions.filter((day) => day > bars[0]!.time && day < last.time && !(had.has(day) && hasVolume(had.get(day)!)));
  if (last.time !== bars[0]!.time && !hasVolume(last)) gaps.push(last.time);
  const behind = sessions.filter((day) => day > last.time).length;
  return behind || gaps.length ? { behind, gaps } : null;
}

/** The session whose prices are the newest there can be: today's from its opening on. */
export function currentSession(now: number): string {
  const { day, minutes } = newYork(now);
  return isSession(day) && minutes >= OPENS ? day : lastClosedSession(now);
}

/** What to ask for, each in the order given. */
export interface Plan {
  /** Only the latest session: 20 stocks to a request. */
  latest: string[];
  /** The last month, a stock each. */
  month: string[];
  /** Everything, a stock each. */
  all: string[];
  /** Lack a day that most stocks lack, and nothing else. A few are asked first, and these only once those have it again. */
  waiting: string[];
}

/** Days that more than half of `count` stocks lack though they have a later one: the source has lost them. */
export function lostDays(lacks: Iterable<Lack>, count: number): Set<string> {
  const days = new Map<string, number>();
  for (const { gaps } of lacks) for (const day of gaps) days.set(day, (days.get(day) ?? 0) + 1);
  return new Set([...days].flatMap(([day, n]) => (n > count / 2 ? [day] : [])));
}

/** `short`: whether the short form is about the session that's due. From the next opening on it isn't. */
export function planOf(symbols: readonly string[], lacks: ReadonlyMap<string, Lack>, short: boolean): Plan {
  const plan: Plan = { latest: [], month: [], all: [], waiting: [] }, lost = lostDays(lacks.values(), symbols.length);
  for (const symbol of symbols) {
    const lack = lacks.get(symbol);
    if (!lack) continue;
    const { behind } = lack, isWhole = lack.gaps.every((day) => lost.has(day));
    if (behind === Infinity) plan.all.push(symbol);
    else if (behind > 1 || !isWhole || (behind && !short)) plan.month.push(symbol);
    else (behind ? plan.latest : plan.waiting).push(symbol);
  }
  return plan;
}

/**
 * `bars` with the session `due` from the short form, which is about `day`; null where that can't be right and the stock
 * has to be asked for by itself. The close it names for the day before has to be the stored one: after a split or a
 * correction it isn't. The open isn't in there, and 0 says so, as it does for a volume.
 */
export function withShortDay(bars: readonly Bar[], due: string, day: string, { price, high, low, volume, previousClose }: SparkDay): Bar[] | null {
  const stored = bars.filter((b) => b.time < due), last = stored.at(-1);
  if (day !== due || last?.time !== sessionBefore(due) || !previousClose || !isSame(previousClose, last.close)) return null;
  if (!high || !low || volume === null) return null;
  const bar = { time: due, open: 0, high: Math.max(high, price), low: Math.min(low, price), close: price, volume };
  return hasVolume(bar) ? [...stored, bar] : null;
}

/**
 * The first day on which the stored close isn't the source's, among those that both know; null where all agree. After a
 * split, a spin-off or a correction old prices change, and the stock has to be fetched whole.
 */
export function firstDifference(stored: readonly Bar[], closes: ReadonlyMap<string, number>): string | null {
  return stored.find((b) => !b.partial && closes.has(b.time) && !isSame(closes.get(b.time)!, b.close))?.time ?? null;
}

/**
 * `bars` with the days that are missing among `sessions` and whose close is known, or that are `awaited`: then the close is
 * NaN, as high and low are for all of them, and the volume 0, for "not known". Null where nothing is to be added. For measuring only, and not to be stored.
 */
export function withKnownCloses(bars: readonly Bar[], sessions: readonly string[], closes: ReadonlyMap<string, number>, awaited: readonly string[] = []): Bar[] | null {
  const had = new Set(bars.slice(-2 * sessions.length).map((b) => b.time)), first = bars[0]?.time ?? "", last = bars.at(-1)?.time ?? "";
  const more = sessions.filter((day) => day > first && day < last && !had.has(day) && (closes.has(day) || awaited.includes(day)));
  return more.length ? [...bars, ...more.map((time): Bar => ({ time, open: 0, high: NaN, low: NaN, close: closes.get(time) ?? NaN, volume: 0 }))].sort((a, b) => a.time.localeCompare(b.time)) : null;
}

/** `bars` as they came, but a stored day stays where it has the same close and a volume, and the new one has none. */
export function keepWhole(bars: readonly Bar[], stored: readonly Bar[]): Bar[] {
  const had = new Map(stored.map((b) => [b.time, b]));
  return bars.map((bar) => {
    const before = hasVolume(bar) ? undefined : had.get(bar.time);
    return before && !before.partial && hasVolume(before) && isSame(before.close, bar.close) ? before : bar;
  });
}

/** Each stock is fetched whole once in so many sessions, whatever the days between looked like. */
const ROUND = 20;

/** The stocks whose turn it is: those longest not fetched whole. `whole` has the day of each one's last time. */
export function onTurn(symbols: readonly string[], whole: ReadonlyMap<string, string>, due: string): string[] {
  const of = (symbol: string) => whole.get(symbol) ?? "", left = symbols.filter((s) => of(s) < due);
  // Those of today count, so that a second look on the same day doesn't take the next twentieth.
  const most = Math.max(0, Math.ceil(symbols.length / ROUND) - (symbols.length - left.length));
  return left.sort((a, b) => of(a).localeCompare(of(b)) || a.localeCompare(b)).slice(0, most);
}

/** A payment may come some days sooner than by the rhythm so far; after so many days without it, it isn't waited for. */
const SOONER = 3, WAITED = 21;

/**
 * Whether a dividend may have come that isn't known yet: after any of the last four gaps between two, as many pay in March
 * and August, say. The short form names none, so
 * such a stock is asked for by itself each evening until it's there. `known`: up to which day its dividends are known.
 */
export function mayHavePaid(dividends: readonly { date: string }[], known: string, due: string): boolean {
  const days = [...new Set(dividends.map((d) => d.date))].filter((d) => d > daysAfter(due, -800)).sort(), last = days.at(-1);
  if (!last || days.length < 2 || known >= due) return false;
  const between = days.slice(1).map((day, i) => daysBetween(days[i]!, day)).slice(-4), since = daysBetween(last, due);
  return between.some((gap) => since >= gap - SOONER && since <= gap + WAITED);
}
