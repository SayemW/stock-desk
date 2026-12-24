// Brings the stored prices of the app at home up to date with few requests. What a stock lacks is read from its stored
// days each time, so it doesn't matter where the last run stopped.
import { barsOf, download, isNone, keptPrices, saveBars, saveFilled, SETTLED } from "./bulk.ts";
import { downloadCloses, knownCloses } from "./closes.ts";
import { db } from "./db.ts";
import { HttpError } from "./fetch.ts";
import { giveWay } from "./give-way.ts";
import { hoursOfSome } from "./lost-day.ts";
import { bulk, PRICE_READING, recentHistory, updatedHistory } from "./yahoo.ts";
import { BESIDE } from "../shared/beside.ts";
import { closedAt, lastClosedSession, newYork } from "../shared/calendar.ts";
import { currentSession, keepWhole, lackOf, lastSessions, lostDays, mayHavePaid, onTurn, planOf, withShortDay, type Lack } from "../shared/catch-up.ts";
import { fromHours, withDays } from "../shared/lost-day.ts";
import { KEPT } from "../shared/past-day.ts";
import { readSpark, SPARK_MOST, sparkUrl, yahooName, type SparkAnswer } from "../shared/spark.ts";
import type { Bar, History } from "../shared/types.ts";

type Client = (url: string) => Promise<Response>;

/** The session that all stocks should reach by now. */
export const dueSession = (now: number) => lastClosedSession(now, SETTLED);

const settledAt = (due: string) => closedAt(due) + SETTLED * 60_000;

/** The stocks asked for since the session `due` was final: what they lack of it the source hasn't got, as they didn't trade. */
export const askedSince = (due: string) => new Set(db.prepare("SELECT symbol FROM prices WHERE outcome = 'ok' AND fetched_at >= ?").all(settledAt(due)).map((r) => String(r.symbol)));

/** What each stored stock lacks. Unless `evenAsked`, not those that were asked for since the session's end: what they lack then, the source hasn't got. */
async function lacksOf(due: string, evenAsked = false): Promise<Map<string, Lack>> {
  const sessions = lastSessions(due), found = new Map<string, Lack>(), pause = giveWay(), settled = settledAt(due);
  for (const row of db.prepare("SELECT symbol, outcome, bars, reading, fetched_at FROM prices").iterate()) {
    const lack = row.bars && row.reading === PRICE_READING ? lackOf(JSON.parse(String(row.bars)) as Bar[], sessions) : { behind: Infinity, gaps: [] };
    if (lack && (evenAsked || row.outcome === "failed" || Number(row.fetched_at) < settled)) found.set(String(row.symbol), lack);
    await pause();
  }
  return found;
}

const NEW = db.prepare("INSERT OR IGNORE INTO fetched SELECT symbol, date(fetched_at / 1000, 'unixepoch'), date(fetched_at / 1000, 'unixepoch') FROM prices WHERE symbol = ? AND bars IS NOT NULL");
const FETCHED = db.prepare("INSERT INTO fetched VALUES (?1, ?2, ?3) ON CONFLICT (symbol) DO UPDATE SET whole = max(whole, ?2), events = ?3");

/** The lost days that a stock's hours didn't have when they were asked for: it didn't trade then, or isn't known by the hour. */
db.exec("CREATE TABLE IF NOT EXISTS without_hours (symbol TEXT, day TEXT, PRIMARY KEY (symbol, day)) WITHOUT ROWID");
const NO_HOURS = db.prepare("INSERT OR IGNORE INTO without_hours VALUES (?, ?)");
/** As "symbol day". */
export const withoutHours = () => new Set(db.prepare("SELECT symbol, day FROM without_hours").all().map((r) => `${r.symbol} ${r.day}`));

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

/** Those with a dividend that may have come since theirs were last known. */
function payersOf(due: string): Set<string> {
  const rows = db.prepare("SELECT p.symbol, p.dividends, coalesce(f.events, date(p.fetched_at / 1000, 'unixepoch')) AS known FROM prices p LEFT JOIN fetched f USING (symbol) WHERE p.dividends IS NOT NULL AND p.dividends != '[]'").all();
  return new Set(rows.flatMap((r) => (mayHavePaid(JSON.parse(String(r.dividends)) as { date: string }[], String(r.known), due) ? [String(r.symbol)] : [])));
}

/** So many of the most looked at say whether the source has a lost day again. */
const ASKED_FIRST = 20;
export interface Steps {
  /** How far it is, where it takes a while: the latest day or the closes of all, then the days of one stock after the other. */
  progress?(step: "closes" | "days", done: number, of: number): void;
  /** Refused for now, it goes on at `until`. */
  held?(error: unknown, until: number): void;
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

/** `download`, but where it's stopped before its end, by a refusal or without a connection, that is an error. */
export async function downloadAll(symbols: readonly string[], fetchHistory: (symbol: string) => Promise<History>, { since, held, progress }: Pick<Steps, "held"> & { since?: number; progress?(done: number, of: number): void } = {}): Promise<void> {
  let trouble: unknown = null, inARow = 0, left = 0;
  await download([...symbols], (symbol) => fetchHistory(symbol).then(
    (history) => { inARow = 0; return history; },
    (error: unknown) => { trouble = error; inARow = isNone(error) ? 0 : inARow + 1; throw error; },
  ), { since, held, progress: (done, of) => { left = of - done; progress?.(done, of); } });
  // One stock that fails is its own matter; so many in a row, or a stop before the end, aren't.
  if (inARow >= 25 || (inARow && left)) throw trouble as Error;
}

/** Asks for each stock by itself. A day that comes with less than what is stored doesn't take its place. */
async function takeEach(symbols: readonly string[], all: ReadonlySet<string>, { whole, month, now }: Required<Pick<Steps, "whole" | "month" | "now">>, { progress, held }: Pick<Steps, "progress" | "held"> = {}) {
  await downloadAll(symbols, async (symbol) => {
    const stored = keptPrices(symbol)?.bars ?? [], isWhole = all.has(symbol), history = await (isWhole ? whole(symbol) : month(symbol)), today = newYork(now).day;
    FETCHED.run(symbol, isWhole ? today : "", today);
    return { ...history, bars: keepWhole(history.bars, stored) };
  }, { since: Infinity, held, progress: (done, of) => { if (of >= MANY) progress?.("days", done, of); } });
}

/** Of the stocks that wait for a lost day, a few are asked. Gives the others if most of those have it now. */
async function askFirst(waiting: readonly string[], due: string, ask: (symbols: readonly string[]) => Promise<void>): Promise<string[]> {
  const some = waiting.slice(0, ASKED_FIRST);
  if (!some.length) return [];
  await ask(some);
  const sessions = lastSessions(due), mended = some.filter((s) => !lackOf(keptPrices(s)?.bars ?? [], sessions));
  return mended.length > some.length / 2 ? waiting.slice(ASKED_FIRST) : [];
}

/** So many stocks say which days are lost: all of them would take too long at each ranking. */
const SAMPLE = 400, TOO_FEW = 20;

/** The days among `sessions` that most stocks lack, by some of them. */
export function lostAmong(sessions: readonly string[]): string[] {
  const lacks = db.prepare("SELECT bars FROM prices WHERE bars IS NOT NULL ORDER BY symbol LIMIT ?").all(SAMPLE)
    .map((r) => lackOf(JSON.parse(String(r.bars)) as Bar[], sessions)).filter((lack) => lack?.behind !== Infinity);
  return lacks.length < TOO_FEW ? [] : [...lostDays(lacks.filter((lack) => lack !== null), lacks.length)];
}

/** Which stocks have nothing of a day that most stocks lack, and of which days. */
async function withoutLostDays(symbols: readonly string[], due: string): Promise<[symbol: string, missing: string[]][]> {
  const lacks = await lacksOf(due, true), lost = lostDays(lacks.values(), symbols.length), never = withoutHours(), found: [string, string[]][] = [], pause = giveWay();
  for (const symbol of symbols) {
    const gaps = lacks.get(symbol)?.gaps.filter((day) => lost.has(day));
    if (!gaps?.length) continue;
    const had = new Set(barsOf(symbol).map((b) => b.time)), missing = gaps.filter((day) => !had.has(day) && !never.has(`${symbol} ${day}`));
    if (missing.length) found.push([symbol, missing]);
    await pause();
  }
  return found;
}

/** Puts in what the hours of up to five stocks give of their missing days; what those don't have isn't asked for again. Gives how many stocks got any. */
async function fillSome(some: readonly [string, string[]][], client: Client): Promise<number> {
  const found = await hoursOfSome(client, some.map(([symbol, missing]) => ({ symbol, missing, closes: knownCloses(symbol) })));
  let filled = 0;
  for (const [symbol, missing] of some) {
    const its = found.get(symbol);
    // It couldn't be asked for: another time.
    if (!its) continue;
    // Read only now, as it may have been fetched meanwhile.
    const { hours, closes } = its, all: History = { symbol, bars: barsOf(symbol), splits: [], firstTradeDate: null, fetchedAt: "" }, had = new Set(all.bars.map((b) => b.time));
    const lost = missing.filter((day) => !had.has(day)), made = fromHours(all, lost, hours, closes), has = new Set(made.map((b) => b.time));
    if (made.length) {
      saveFilled(symbol, withDays(all, made).bars.slice(-KEPT));
      filled++;
    }
    for (const day of lost) if (!has.has(day)) NO_HOURS.run(symbol, day);
  }
  return filled;
}

/**
 * The days that most stocks lack, by their hours: a request or two for five stocks, for those that have no such day at
 * all. They come after everything else, and until then such a stock is measured by the day's close.
 */
export async function fillLost(symbols: readonly string[], { progress, now = Date.now(), client = bulk }: Pick<Steps, "progress" | "now" | "client"> = {}): Promise<number> {
  const queue = await withoutLostDays(symbols, dueSession(now));
  let filled = 0, failed = 0;
  for (let at = 0; at < queue.length; at += BESIDE) {
    const some = queue.slice(at, at + BESIDE);
    try {
      filled += await fillSome(some, client);
      failed = 0;
    } catch (error) {
      // As in a download: some that fail are their own matter.
      if (++failed >= 5 || (error instanceof HttpError && error.status === 429)) throw error;
    }
    progress?.("days", at + some.length, queue.length);
  }
  if (queue.length) console.log(`Days that Yahoo has lost, by their hours: filled in for ${filled} of ${queue.length} stocks.`);
  return filled;
}

/**
 * Fetches what the stored prices of `symbols`, the most looked at first, lack up to the last closed session. A refusal
 * ends it with an error, and the next look goes on from what is there then. Says whether there was anything to fetch.
 */
export async function catchUp(symbols: readonly string[], { progress, held, ready, now = Date.now(), ...given }: Steps = {}): Promise<boolean> {
  const { client, ...single } = { ...fromYahoo, ...given }, due = dueSession(now), lacks = await lacksOf(due);
  const known = new Set(db.prepare("SELECT symbol FROM prices").all().map((r) => String(r.symbol)));
  for (const symbol of symbols) if (!known.has(symbol)) lacks.set(symbol, { behind: Infinity, gaps: [] });
  const plan = planOf(symbols, lacks, currentSession(now) === due), paying = payersOf(due);
  plan.month.push(...plan.latest.filter((s) => paying.has(s)));
  plan.latest = plan.latest.filter((s) => !paying.has(s));
  const others = await takeLatest(plan.latest, due, client, progress);
  const alone = new Set([...plan.month, ...plan.all, ...others]), turn = onTurn(symbols.filter((s) => !alone.has(s)), wholeDays(), newYork(now).day);
  const all = new Set([...plan.all, ...turn]), ask = (some: readonly string[]) => takeEach(some, all, { ...single, now }, { held, ...(alone.size >= MANY && { progress }) });
  // Many are days behind: their closes are there in minutes, and the days follow.
  if (alone.size >= MANY) await downloadCloses(symbols.filter((s) => alone.has(s)), { client, progress: (done, of) => progress?.("closes", done, of) });
  if (plan.latest.length || alone.size) ready?.();
  for (const symbol of await askFirst(plan.waiting, due, ask)) alone.add(symbol);
  console.log(`Prices up to ${due}: the latest day alone for ${plan.latest.length - others.length} stocks, ${alone.size} by themselves, ${turn.length} in their turn, ${plan.waiting.length} wait for a day that is lost.`);
  await ask([...symbols.filter((s) => alone.has(s)), ...turn.filter((s) => !alone.has(s))]);
  // Who still has nothing of a lost day, as after a first start that was stopped before its end: also on a later day.
  const filled = await fillLost(symbols, { progress, now, client });
  return !!(plan.latest.length || alone.size || turn.length || filled);
}
