// Brings the stored prices of the app at home up to date with few requests. What a stock lacks is read from its stored
// days each time, so it doesn't matter where the last run stopped.
import { download, keptPrices, saveBars, SETTLED } from "./bulk.ts";
import { downloadCloses } from "./closes.ts";
import { db } from "./db.ts";
import { giveWay } from "./give-way.ts";
import { bulk, PRICE_READING, recentHistory, updatedHistory } from "./yahoo.ts";
import { closedAt, lastClosedSession, newYork } from "../shared/calendar.ts";
import { currentSession, keepWhole, lackOf, lastSessions, onTurn, planOf, withShortDay, type Lack } from "../shared/catch-up.ts";
import { KEPT } from "../shared/past-day.ts";
import { readSpark, SPARK_MOST, sparkUrl, yahooName, type SparkAnswer } from "../shared/spark.ts";
import type { Bar, History } from "../shared/types.ts";

// When a stock was last fetched whole, and up to when its splits and dividends are known. Without a row: when its prices were fetched.
db.exec("CREATE TABLE IF NOT EXISTS fetched (symbol TEXT PRIMARY KEY, whole TEXT NOT NULL, events TEXT NOT NULL)");

type Client = (url: string) => Promise<Response>;

/** The session that all stocks should reach by now. */
export const dueSession = (now: number) => lastClosedSession(now, SETTLED);

/** What each stored stock lacks. Not those that were asked for since the session's end: what they lack then, the source hasn't got. */
async function lacksOf(due: string): Promise<Map<string, Lack>> {
  const sessions = lastSessions(due), found = new Map<string, Lack>(), pause = giveWay(), settled = closedAt(due) + SETTLED * 60_000;
  for (const row of db.prepare("SELECT symbol, outcome, bars, reading, fetched_at FROM prices").iterate()) {
    const lack = row.bars && row.reading === PRICE_READING ? lackOf(JSON.parse(String(row.bars)) as Bar[], sessions) : { behind: Infinity, gaps: [] };
    if (lack && (row.outcome === "failed" || Number(row.fetched_at) < settled)) found.set(String(row.symbol), lack);
    await pause();
  }
  return found;
}

const NEW = db.prepare("INSERT OR IGNORE INTO fetched SELECT symbol, date(fetched_at / 1000, 'unixepoch'), date(fetched_at / 1000, 'unixepoch') FROM prices WHERE symbol = ? AND bars IS NOT NULL");
const FETCHED = db.prepare("INSERT INTO fetched VALUES (?1, ?2, ?3) ON CONFLICT (symbol) DO UPDATE SET whole = max(whole, ?2), events = ?3");

/** From so many on that are days behind, all closes come first. */
const MANY = 200;

/** The session `due` of these stocks, 20 to a request. Gives those that it can't be put after: they have to be asked for by themselves. */
async function takeLatest(symbols: readonly string[], due: string, client: Client, progress?: Steps["progress"]): Promise<string[]> {
  const others: string[] = [];
  for (let at = 0; at < symbols.length; at += SPARK_MOST) {
    const some = symbols.slice(at, at + SPARK_MOST);
    const days = readSpark((await (await client(sparkUrl(some.map(yahooName), Date.now()))).json()) as SparkAnswer);
    for (const symbol of some) {
      const day = days.get(yahooName(symbol)), kept = day && keptPrices(symbol);
      const bars = day && kept && withShortDay(kept.bars, due, newYork(day.at).day, day);
      if (!bars) others.push(symbol);
      else {
        // Before its prices count as fetched now.
        NEW.run(symbol);
        saveBars(symbol, bars.slice(-KEPT));
      }
    }
    if (symbols.length >= MANY) progress?.("closes", at + some.length, symbols.length);
  }
  return others;
}

const wholeDays = () => new Map(db.prepare("SELECT p.symbol, coalesce(f.whole, date(p.fetched_at / 1000, 'unixepoch')) AS whole FROM prices p LEFT JOIN fetched f USING (symbol) WHERE p.bars IS NOT NULL")
  .all().map((r) => [String(r.symbol), String(r.whole)]));

/** Up to which day each stock's dividends are known, where that isn't its latest. */
export const eventsUntil = () => new Map(db.prepare("SELECT symbol, events FROM fetched").all().map((r) => [String(r.symbol), String(r.events)]));

/** So many of the most looked at say whether the source has a lost day again. */
const ASKED_FIRST = 20;
export interface Steps {
  /** How far it is, where it takes a while: the latest day or the closes of all, then the days of one stock after the other. */
  progress?(step: "closes" | "days", done: number, of: number): void;
  /** The latest prices of all are there, and what follows takes long or changes little. */
  ready?(): void;
  now?: number;
  client?: Client;
  whole?(symbol: string): Promise<History>;
  month?(symbol: string): Promise<History>;
}

const fromYahoo = {
  client: bulk, whole: (symbol: string) => recentHistory(symbol, keptPrices(symbol)), month: (symbol: string) => updatedHistory(symbol, keptPrices(symbol)),
};

/** Asks for each stock by itself. A day that comes with less than what is stored doesn't take its place. Throws where it was refused on the way. */
async function takeEach(symbols: readonly string[], all: ReadonlySet<string>, { whole, month, now }: Required<Pick<Steps, "whole" | "month" | "now">>, progress?: Steps["progress"]) {
  let trouble: unknown = null, inARow = 0, asked = 0;
  await download([...symbols], async (symbol) => {
    const stored = keptPrices(symbol)?.bars ?? [], isWhole = all.has(symbol);
    const history = await (isWhole ? whole(symbol) : month(symbol)).catch((error: unknown) => { trouble = error; inARow++; throw error; });
    inARow = 0;
    const today = newYork(now).day;
    FETCHED.run(symbol, isWhole ? today : "", today);
    return { ...history, bars: keepWhole(history.bars, stored) };
  }, { since: Infinity, progress: (done, of) => { asked = done; if (of >= MANY) progress?.("days", done, of); } });
  // One stock that fails is its own matter; so many in a row, or a stop before the end, aren't.
  if (inARow >= 25 || (inARow && asked < symbols.length)) throw trouble as Error;
}

/** Of the stocks that wait for a lost day, a few are asked. Gives the others if most of those have it now. */
async function askFirst(waiting: readonly string[], due: string, ask: (symbols: readonly string[]) => Promise<void>): Promise<string[]> {
  const some = waiting.slice(0, ASKED_FIRST);
  if (!some.length) return [];
  await ask(some);
  const sessions = lastSessions(due), mended = some.filter((s) => !lackOf(keptPrices(s)?.bars ?? [], sessions));
  return mended.length > some.length / 2 ? waiting.slice(ASKED_FIRST) : [];
}

/**
 * Fetches what the stored prices of `symbols`, the most looked at first, lack up to the last closed session. A refusal
 * ends it with an error, and the next look goes on from what is there then. Says whether there was anything to fetch.
 */
export async function catchUp(symbols: readonly string[], { progress, ready, now = Date.now(), ...given }: Steps = {}): Promise<boolean> {
  const { client, ...single } = { ...fromYahoo, ...given }, due = dueSession(now), lacks = await lacksOf(due);
  const known = new Set(db.prepare("SELECT symbol FROM prices").all().map((r) => String(r.symbol)));
  for (const symbol of symbols) if (!known.has(symbol)) lacks.set(symbol, { behind: Infinity, gaps: [] });
  const plan = planOf(symbols, lacks, currentSession(now) === due);
  const others = await takeLatest(plan.latest, due, client, progress);
  const alone = new Set([...plan.month, ...plan.all, ...others]), turn = onTurn(symbols.filter((s) => !alone.has(s)), wholeDays(), newYork(now).day);
  const all = new Set([...plan.all, ...turn]), ask = (some: readonly string[]) => takeEach(some, all, { ...single, now }, alone.size >= MANY ? progress : undefined);
  // Many are days behind: their closes are there in minutes, and the days follow.
  if (alone.size >= MANY) await downloadCloses(symbols.filter((s) => alone.has(s)), { client, progress: (done) => progress?.("closes", done, alone.size) });
  if (plan.latest.length || alone.size) ready?.();
  for (const symbol of await askFirst(plan.waiting, due, ask)) alone.add(symbol);
  console.log(`Prices up to ${due}: the latest day alone for ${plan.latest.length - others.length} stocks, ${alone.size} by themselves, ${turn.length} in their turn, ${plan.waiting.length} wait for a day that is lost.`);
  await ask([...symbols.filter((s) => alone.has(s)), ...turn.filter((s) => !alone.has(s))]);
  return !!(plan.latest.length || alone.size || turn.length);
}
