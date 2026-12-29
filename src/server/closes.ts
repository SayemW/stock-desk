// The first download of all stocks takes most of an hour. Their closes come first, in some minutes, so that what
// needs no more is there for every stock from the start. A store of their own: nothing takes them for whole days.
import { db } from "./db.ts";
// Makes the table of the whole days, which take the closes' place.
import { EARLY, freshSince, isEarly } from "./bulk.ts";
import { foundSplits } from "./found-splits.ts";
import { bulk } from "./yahoo.ts";
import { barsFrom, closesUrl, isLost, onSessions, readCloses, type Closes, type YearRange } from "../shared/closes.ts";
import { closedAt, lastClosedSession, newYork, sessionBefore } from "../shared/calendar.ts";
import { CORRECTIONS } from "../shared/corrections.ts";
import { readSpark, SPARK_MOST, sparkUrl, yahooName, type SparkAnswer } from "../shared/spark.ts";
import type { Bar } from "../shared/types.ts";

db.exec("CREATE TABLE IF NOT EXISTS closes (symbol TEXT PRIMARY KEY, found TEXT NOT NULL, fetched_at INTEGER NOT NULL)");

const WITHOUT_DAYS = "symbol NOT IN (SELECT symbol FROM prices WHERE bars IS NOT NULL OR outcome = 'none')";

type Client = (url: string) => Promise<Response>;
const ask = async (client: Client, url: string) => (await (await client(url)).json()) as SparkAnswer;

/** The closes of some stocks, by Yahoo's symbol. A lost day's comes from the answer for the day after, as long as that is the latest. */
async function fetchCloses(client: Client, names: readonly string[]): Promise<Map<string, Closes>> {
  const found = readCloses(await ask(client, closesUrl(names)));
  if (!found.size) return found;
  const days = [...found.values()].flatMap((s) => [s.days[0]!, s.days.at(-1)!]).sort(), start = days[0]!, last = days.at(-1)!, before = sessionBefore(last);
  const now = isLost(found.values(), before) ? readSpark(await ask(client, sparkUrl(names, Date.now()))) : new Map<string, never>();
  return new Map([...found].map(([name, closes]) => {
    const day = now.get(name), known = day && newYork(day.at).day === last ? day.previousClose : null;
    return [name, onSessions(closes, start, (at) => (at === before ? known : null))];
  }));
}

const corrected = new Set(CORRECTIONS.map((c) => c.symbol));
/** Whether we put its prices right, which takes whole days: it gets no closes, so its days had better come first. */
const needsDays = (symbol: string): boolean => corrected.has(symbol) || foundSplits(symbol).length > 0;

/** The most looked at get their whole days before the others. */
const MOST_LOOKED_AT = 500;
/** What the 200-day average goes by, and a month more. */
const SOON_MISSED = 221;

/** In which order a first start fetches the whole days: `likely` has the most looked at first. Those we put right have no closes, and one with a day missing has no 200-day average. */
export function wholeFirst(likely: readonly string[]): string[] {
  const gaps = new Set(db.prepare("SELECT symbol, found FROM closes").all()
    .filter(({ found }) => (JSON.parse(String(found)) as Closes).close.slice(-SOON_MISSED).includes(null)).map((r) => String(r.symbol)));
  return [...new Set([...likely.filter(needsDays), ...likely.slice(0, MOST_LOOKED_AT), ...likely.filter((s) => gaps.has(s)), ...likely])];
}

/**
 * Forgets what was asked for before the closing auction of its last day was in: as that day's close it would be wrong, also on
 * a later day. One that still trades stays. Gives from when on closes count.
 */
export function forgetEarly(now: number): number {
  const settled = (day: string) => closedAt(day) + EARLY * 60_000, last = "json_extract(found, '$.days[#-1]')";
  for (const { day } of db.prepare(`SELECT DISTINCT ${last} AS day FROM closes`).all() as { day: string }[]) {
    if (now >= settled(day)) db.prepare(`DELETE FROM closes WHERE ${last} = ? AND fetched_at < ?`).run(day, settled(day));
  }
  return settled(lastClosedSession(now, EARLY));
}

/**
 * The closes of all `symbols` that have no fresh ones yet: for those without days, or whose days end too early. The first refusal or failure ends it, and
 * says so: the whole days come all the same.
 */
export async function downloadCloses(symbols: readonly string[], { client = bulk, progress }: { client?: Client; progress?(done: number, of: number): void } = {}): Promise<"all" | "stopped"> {
  const now = Date.now(), since = Math.max(freshSince(now), forgetEarly(now));
  const have = new Set(db.prepare("SELECT symbol FROM closes WHERE fetched_at >= ? UNION SELECT symbol FROM prices WHERE outcome = 'none'").all(since).map((r) => String(r.symbol)));
  const queue = symbols.filter((s) => !have.has(s) && !needsDays(s));
  const save = db.prepare("INSERT OR REPLACE INTO closes VALUES (?, ?, ?)");
  for (let at = 0; at < queue.length; at += SPARK_MOST) {
    const some = queue.slice(at, at + SPARK_MOST);
    try {
      const found = await fetchCloses(client, some.map(yahooName));
      for (const symbol of some) {
        const closes = found.get(yahooName(symbol));
        if (closes) save.run(symbol, JSON.stringify(closes), Date.now());
      }
      progress?.(at + some.length, queue.length);
    } catch (error) {
      console.error(`Closes stopped after ${at} of ${queue.length} stocks:`, (error as Error).message);
      return "stopped";
    }
  }
  return "all";
}

interface Found extends YearRange { symbol: string; bars: Bar[]; firstTrade: string | null }

/** The closes that reach the session `from`, as bars, one stock at a time: also of those whose whole days came meanwhile, as whoever read the days may have passed their place before. */
export function* closesOnly(from: string): Generator<Found> {
  for (const row of db.prepare("SELECT symbol, found, fetched_at FROM closes WHERE json_extract(found, '$.days[#-1]') >= ? ORDER BY symbol").iterate(from)) {
    const closes = JSON.parse(String(row.found)) as Closes;
    // Until the closing auction is in the day isn't over.
    if (isEarly(closes.days.at(-1)!, Number(row.fetched_at))) closes.partial = true;
    yield { symbol: String(row.symbol), bars: barsFrom(closes), firstTrade: closes.firstTrade, high: closes.high, low: closes.low };
  }
}

export const closesCount = () => Number(db.prepare(`SELECT count(*) AS n FROM closes WHERE ${WITHOUT_DAYS}`).get()!.n);

/** The high and low of the year that came with the closes. */
export function knownRange(symbol: string): YearRange {
  const row = db.prepare("SELECT json_extract(found, '$.high') AS high, json_extract(found, '$.low') AS low FROM closes WHERE symbol = ?").get(symbol);
  return { high: row?.high as number | null | undefined, low: row?.low as number | null | undefined };
}

/** One stock's known closes by day; none without a row. */
export function knownCloses(symbol: string): Map<string, number> {
  const row = db.prepare("SELECT found FROM closes WHERE symbol = ?").get(symbol);
  if (!row) return new Map();
  const { days, close } = JSON.parse(String(row.found)) as Closes;
  return new Map(days.flatMap((day, i) => (close[i] ? [[day, close[i]] as const] : [])));
}

/** Whether there are any that reach the session `from`: then stored days that end before it are on their way out. */
export const hasCloses = (from: string) => !!db.prepare("SELECT 1 FROM closes WHERE json_extract(found, '$.days[#-1]') >= ? LIMIT 1").get(from);

/** Once the whole days are there. */
export const forgetCloses = () => { db.exec("DELETE FROM closes"); };
