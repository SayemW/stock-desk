// Whether prices have reached the levels people wait for. The same for the program at home and for the
// host's timed function: where prices come from and what's done with the answer is up to them.
import { newYork, sessionBefore } from "./calendar.ts";
import type { IntradayBar } from "./intraday.ts";
import { phaseAt, splitSince } from "./live.ts";
import { SPARK_MOST, type SparkDay } from "./spark.ts";
import type { Bar, Split } from "./types.ts";

/** One alert that hasn't been met yet. */
export interface Watched {
  symbol: string;
  kind: "price" | "sma50" | "sma200";
  above: boolean;
  /** For a price; on the shares of the day it was set. */
  target: number | null;
  /** When it was set or last changed, in ms: nothing from before counts. */
  since: number;
}

/** What is known of a stock from the days before today. */
export interface Known {
  day: string;
  close: number;
  /**
   * The mean of its latest 49 closes, and of 199. Today's price is over the average of 50 days, itself
   * included, exactly when it's over the mean of the 49 before it.
   */
  mean49: number | null;
  mean199: number | null;
  splits: readonly Split[];
}

/** What the days before today say; `today`'s own bar may be there already. */
export function knownFrom(bars: readonly Bar[], splits: Known["splits"], today: string): Known | null {
  const before = bars.filter((b) => b.time < today), last = before.at(-1);
  if (!last) return null;
  const mean = (n: number) => (before.length < n ? null : before.slice(-n).reduce((sum, b) => sum + b.close, 0) / n);
  return { day: last.time, close: last.close, mean49: mean(49), mean199: mean(199), splits };
}

/** A minute of trading, by its start. */
export type Minute = Pick<IntradayBar, "at" | "high" | "low">;

/** Not had yet, but asked for in one of the next checks. */
export type Later = "later";

export interface Source {
  /** Null where there's nothing to know. Undefined where it can't be had now: then nothing is said, as a split may have moved the level. */
  known(symbol: string): Known | null | undefined;
  /** The same for those of which `known` has nothing, such as ETFs: no night has them. */
  others?(symbols: readonly string[], now: number): Promise<(symbol: string) => ReturnType<Source["known"]> | Later>;
  /** The day so far of at most 20 symbols. It throws if they can't be had. */
  days(symbols: string[]): Promise<ReadonlyMap<string, SparkDay>>;
  /** Today's minutes of one stock. It throws, too. */
  minutes(symbol: string): Promise<readonly Minute[]>;
}

export interface Met<W> { alert: W; at: number; price: number; level: number }
export interface Checked<W> {
  met: Met<W>[];
  /** Alerts that couldn't be checked this time: no prices to be had, or an average that's out of date. */
  failed: W[];
  /** Those of the failed that the next checks will likely know enough of. */
  later: W[];
  /** Alerts on an average that the stock doesn't have, as it hasn't traded for so many days. That's no failure. */
  unknown: W[];
}

/** Stocks whose minutes are fetched in one check: the host allows 50 requests, of which 1,000 stocks take all. */
export const MOST_LOOKS = 10;

/** The price an alert waits for, on today's shares; "unknown" where the stock has no such average, null where a day is missing for it. */
export function levelOf({ kind, target, since }: Watched, known: Known | null | undefined, { at, previousClose }: SparkDay): number | "unknown" | null {
  const today = newYork(at).day;
  const follows = known?.day === sessionBefore(today);
  // A split that takes effect today isn't in the closes from before.
  const split = known && follows && previousClose ? splitSince(known.close, previousClose) : 1;
  if (kind === "price") {
    const later = (known?.splits ?? []).filter((s) => s.date > newYork(since).day && s.date <= today);
    const listed = later.reduce((product, s) => product / s.ratio, 1);
    // One from today may be in the list already, whether or not the closes have it.
    return target === null ? "unknown" : target * listed * (later.some((s) => s.date === today) ? 1 : split);
  }
  const mean = kind === "sma50" ? known?.mean49 : known?.mean199;
  if (mean == null) return "unknown";
  return follows ? mean * split : null;
}

const reached = (above: boolean, price: number, level: number) => (above ? price >= level : price <= level);

/** Met by the latest price, to be looked at by the minute, or neither. */
export function judge(alert: Watched, level: number, day: SparkDay): "met" | "look" | "no" {
  if (day.at < alert.since) return "no";
  if (reached(alert.above, day.price, level)) return "met";
  const furthest = alert.above ? day.high : day.low;
  return furthest !== null && reached(alert.above, furthest, level) ? "look" : "no";
}

/** The first minute that reached the level. One that had begun when the alert was set doesn't count. */
export function firstTouch({ above, since }: Watched, level: number, minutes: readonly Minute[]): { at: number; price: number } | null {
  const found = minutes.find((m) => m.at * 1000 >= since && reached(above, above ? m.high : m.low, level));
  return found ? { at: found.at * 1000, price: above ? found.high : found.low } : null;
}

/** Asked for in one check, as reading two years of days takes the host's processor a while. The others wait for the next. */
export const MOST_ASKED = 2;
/** The day before may come late: then it's looked for again after so many ms. */
const AGAIN = 30 * 60_000;
/** After so many failures in a row nothing waits for a symbol any more, and it's asked for less often, so that it takes no other's place. */
const TRIES = 3, SELDOM = 5 * 60_000;

/** Asks once a day for each symbol, and keeps the answers as long as this lives. */
export function askedOnce(ask: (symbol: string) => Promise<Known | null>): NonNullable<Source["others"]> {
  const held = new Map<string, { today: string; at: number; known: Known | null }>(), failures = new Map<string, { count: number; at: number }>();
  return async (symbols, now) => {
    const today = newYork(now).day, before = sessionBefore(today);
    const isGood = (symbol: string) => {
      const one = held.get(symbol);
      return one?.today === today && (one.known === null || one.known.day === before || now - one.at < AGAIN);
    };
    const hasFailed = (symbol: string) => (failures.get(symbol)?.count ?? 0) >= TRIES;
    const isDue = (symbol: string) => !isGood(symbol) && !(hasFailed(symbol) && now - failures.get(symbol)!.at < SELDOM);
    await Promise.all(turn(symbols.filter(isDue), MOST_ASKED, now).map(async (symbol) => {
      const known = await ask(symbol).catch(() => undefined);
      if (known === undefined) return void failures.set(symbol, { count: (failures.get(symbol)?.count ?? 0) + 1, at: now });
      failures.delete(symbol);
      held.set(symbol, { today, at: now, known });
    }));
    return (symbol) => {
      const one = held.get(symbol);
      return one?.today === today ? one.known : hasFailed(symbol) ? undefined : "later";
    };
  };
}

/** Those whose turn it is, where there are more than can be looked at in one minute. */
export function turn<T>(all: readonly T[], most: number, now: number): T[] {
  if (all.length <= most) return [...all];
  const from = (Math.floor(now / 60_000) * most) % all.length;
  return [...all.slice(from), ...all.slice(0, from)].slice(0, most);
}

interface Look<W> { alert: W; level: number }

/**
 * Goes through the alerts once. Before trading and on days without it nothing is asked for. In the evening
 * the day can still be looked through, for what a check that didn't come has missed.
 */
export async function checkAlerts<W extends Watched>(alerts: readonly W[], source: Source, now: number): Promise<Checked<W>> {
  const result: Checked<W> = { met: [], failed: [], later: [], unknown: [] };
  if (phaseAt(now) === "closed") return result;
  const today = newYork(now).day, bySymbol = Map.groupBy(alerts, (a) => a.symbol), symbols = [...bySymbol.keys()].sort();
  const looks = new Map<string, Look<W>[]>();
  const missing = symbols.filter((s) => !s.startsWith("^") && source.known(s) === null), others = missing.length ? await source.others?.(missing, now) : undefined;
  const knownOf = (symbol: string) => (others && missing.includes(symbol) ? others(symbol) : source.known(symbol));

  const first = (symbol: string, day: SparkDay | undefined) => {
    // Not traded today: there is nothing that could have reached anything.
    if (!day || newYork(day.at).day !== today) return;
    const known = knownOf(symbol);
    if (known === "later") result.later.push(...bySymbol.get(symbol)!);
    if (known === undefined || known === "later") return void result.failed.push(...bySymbol.get(symbol)!);
    for (const alert of bySymbol.get(symbol)!) {
      const level = levelOf(alert, known, day);
      if (level === null || level === "unknown") {
        result[level ?? "failed"].push(alert);
        continue;
      }
      const said = judge(alert, level, day);
      if (said === "met") result.met.push({ alert, at: day.at, price: day.price, level });
      if (said === "look") looks.set(symbol, [...(looks.get(symbol) ?? []), { alert, level }]);
    }
  };
  const batches = Array.from({ length: Math.ceil(symbols.length / SPARK_MOST) }, (_, i) => symbols.slice(i * SPARK_MOST, (i + 1) * SPARK_MOST));
  await Promise.all(batches.map(async (batch) => {
    const days = await source.days(batch).catch(() => null);
    for (const symbol of batch) {
      if (days) first(symbol, days.get(symbol));
      else result.failed.push(...bySymbol.get(symbol)!);
    }
  }));
  await Promise.all(turn([...looks], MOST_LOOKS, now).map(async ([symbol, wanted]) => {
    const minutes = await source.minutes(symbol).catch(() => null);
    for (const { alert, level } of wanted) {
      const touch = minutes && firstTouch(alert, level, minutes);
      if (touch) result.met.push({ alert, ...touch, level });
      else if (!minutes) result.failed.push(alert);
    }
  }));
  return result;
}
