// Brings the stored prices of the app at home up to date with few requests. What a stock lacks is read from its stored
// days each time, so it doesn't matter where the last run stopped.
import { barsOf, download, EARLY, isNone, keptPrices, saveBars, saveFilled, SETTLED } from "./bulk.ts";
import { downloadCloses, knownCloses } from "./closes.ts";
import { db } from "./db.ts";
import { HttpError } from "./fetch.ts";
import { giveWay } from "./give-way.ts";
import { hoursOfSome } from "./lost-day.ts";
import { forgetUntraded, noteUntraded, surelyUntraded, untradedOn } from "./untraded.ts";
import { bulk, PRICE_READING, recentHistory, updatedHistory } from "./yahoo.ts";
import { BESIDE } from "../shared/beside.ts";
import { closedAt, lastClosedSession, newYork, openedAt, sessionBefore } from "../shared/calendar.ts";
import { currentSession, isCut, keepWhole, lackOf, lastSessions, lostDays, mayHavePaid, mendedSession, onTurn, planOf, withShortDay, type Lack } from "../shared/catch-up.ts";
import { fromHours, withDays } from "../shared/lost-day.ts";
import { KEPT } from "../shared/past-day.ts";
import { lastTrades, readSpark, SPARK_MOST, sparkUrl, yahooName, type SparkAnswer, type SparkDay } from "../shared/spark.ts";
import type { Bar, History } from "../shared/types.ts";

type Client = (url: string) => Promise<Response>;

/** The session that all stocks should reach by now. */
export const dueSession = (now: number) => lastClosedSession(now, EARLY);

/** Whether the prices of the session `due` are final. Until then what comes of it is shown and ranked, and asked for again. */
export const isFinal = (due: string, now: number) => now >= closedAt(due) + SETTLED * 60_000;
/** From when on a stock has to have been asked for the session `due`. */
const askedFrom = (due: string, now: number) => closedAt(due) + (isFinal(due, now) ? SETTLED : EARLY) * 60_000;

/** From when on an answer for a month has the session `due` whole, and what isn't in it isn't to be had: the opening after it. Before, Infinity. */
const wholeSince = (due: string, now: number) => (currentSession(now) === due ? Infinity : openedAt(currentSession(now)));

/** The stocks that have no price of the session `due` to come: by the time of their last trade, or as they were asked for once the source has the day whole. */
export function withoutDay(due: string, now = Date.now()): Set<string> {
  const asked = db.prepare("SELECT symbol FROM prices WHERE outcome = 'ok' AND fetched_at >= ?").all(Math.min(wholeSince(due, now), Number.MAX_SAFE_INTEGER));
  return new Set([...untradedOn(due), ...asked.map((r) => String(r.symbol))]);
}

const LATEST: Lack = { behind: 1, gaps: [] };

/** Whether a stock's last day was fetched before its prices were final, or before `from` where it's the session `due`. An older one stayed so where the app was closed after the first round. */
const isUnsettled = (last: string, fetched: number, due: string, from: number) => from > 0 && (last === due ? fetched < from : last < due && !isFinal(last, fetched));

interface Lacks {
  found: Map<string, Lack>;
  /** The stocks whose last day is unsettled, which counts as lacking: that day, and when they were fetched. */
  open: Map<string, { last: string; fetched: number }>;
  /** Those without their older days. */
  cut: Set<string>;
}

/** What each stored stock lacks. */
async function allLacks(due: string, from = 0): Promise<Lacks> {
  const sessions = lastSessions(due), found = new Map<string, Lack>(), open: Lacks["open"] = new Map(), cut = new Set<string>(), pause = giveWay();
  for (const row of db.prepare("SELECT symbol, bars, reading, first_trade, fetched_at FROM prices").iterate()) {
    const bars = row.bars && row.reading === PRICE_READING ? (JSON.parse(String(row.bars)) as Bar[]) : [], symbol = String(row.symbol);
    const last = bars.findLast((b) => !b.partial)?.time, isOpen = !!last && isUnsettled(last, Number(row.fetched_at), due, from);
    const lack = lackOf(isOpen ? bars.filter((b) => b.time < last) : bars, sessions);
    if (lack) found.set(symbol, lack);
    if (isOpen) open.set(symbol, { last, fetched: Number(row.fetched_at) });
    if (isCut(bars, row.first_trade as string | null)) cut.add(symbol);
    await pause();
  }
  return { found, open, cut };
}

/**
 * What is to be asked for. Of a stock that was asked for since the session's end, or once more since its prices are final, that is the newest day alone, where it isn't there:
 * these are `again`. Earlier days that it lacks then, the source hasn't got.
 * One without its older days is fetched whole, and at each look where that failed.
 */
async function lacksOf(due: string, now: number): Promise<Pick<Lacks, "open"> & { lacks: Map<string, Lack>; again: Set<string> }> {
  const from = askedFrom(due, now), { found: lacks, open, cut } = await allLacks(due, from), again = new Set<string>(), sure = surelyUntraded(due), without = wholeSince(due, now) === Infinity ? sure : withoutDay(due, now);
  for (const row of db.prepare("SELECT symbol, outcome FROM prices WHERE outcome <> 'failed' AND fetched_at >= ?").all(from)) {
    const symbol = String(row.symbol);
    cut.delete(symbol);
    if (row.outcome !== "ok" || !lacks.get(symbol)?.behind || without.has(symbol)) lacks.delete(symbol);
    else {
      lacks.set(symbol, LATEST);
      again.add(symbol);
    }
  }
  for (const symbol of cut) lacks.set(symbol, { behind: Infinity, gaps: [] });
  return { lacks, again, open };
}

let missing: Set<string> | undefined;
/** How many stocks' newest day is still to come; undefined before the first look. Those that didn't trade aren't among them. */
export const lacking = () => missing?.size;
const LOADED = db.prepare("SELECT symbol FROM prices WHERE outcome = 'ok'");
/** Those of them that `bulkStatus` counts as loaded. One that couldn't be had isn't there anyway, and mustn't be taken off twice. */
export const lackingLoaded = () => (missing?.size ? LOADED.all().filter((r) => missing!.has(String(r.symbol))).length : missing?.size);

const awaitNone = (untraded: Iterable<string>) => { for (const symbol of untraded) missing?.delete(symbol); };

/** The stocks among `symbols` whose newest day is still to come. */
function stillLacking(symbols: Iterable<string>, due: string, now: number): string[] {
  const sessions = lastSessions(due), without = withoutDay(due, now);
  return [...symbols].filter((symbol) => {
    const bars = barsOf(symbol);
    return bars.length > 0 && !without.has(symbol) && lackOf(bars, sessions)?.behind;
  });
}

const NEW = db.prepare("INSERT OR IGNORE INTO fetched SELECT symbol, date(fetched_at / 1000, 'unixepoch'), date(fetched_at / 1000, 'unixepoch') FROM prices WHERE symbol = ? AND bars IS NOT NULL");
db.exec("CREATE TABLE IF NOT EXISTS final_volumes (symbol TEXT PRIMARY KEY, day TEXT NOT NULL)");
const FINAL = db.prepare("INSERT INTO final_volumes VALUES (?1, ?2) ON CONFLICT (symbol) DO UPDATE SET day = max(day, ?2)");
/** A stock was asked for by itself `now`: up to the latest session that is mended by then, its volumes are the final ones. */
export const noteFinal = (symbol: string, now: number) => FINAL.run(symbol, mendedSession(now));

const FETCHED = db.prepare("INSERT INTO fetched VALUES (?1, ?2, ?3) ON CONFLICT (symbol) DO UPDATE SET whole = max(whole, ?2), events = ?3");

/** The lost days that a stock's hours didn't have when they were asked for: it didn't trade then, or isn't known by the hour. */
db.exec("CREATE TABLE IF NOT EXISTS without_hours (symbol TEXT, day TEXT, PRIMARY KEY (symbol, day)) WITHOUT ROWID");
const NO_HOURS = db.prepare("INSERT OR IGNORE INTO without_hours VALUES (?, ?)");
/** As "symbol day". */
export const withoutHours = () => new Set(db.prepare("SELECT symbol, day FROM without_hours").all().map((r) => `${r.symbol} ${r.day}`));

/** From so many on that are days behind, all closes come first. */
const MANY = 200;

/** What came of asking for the latest day. */
interface Taken {
  /** So many have it now. */
  got: number;
  /** Traded on it, but it can't be put after what is stored: these have to be asked for by themselves. */
  others: string[];
  /** Didn't trade on it, or the answer doesn't say. */
  silent: string[];
}

/** Notes where a stock's last trade was before the session `due`, and all is there up to it. Says whether it did trade on that day. */
function tradedOn(due: string, last: string | undefined, symbol: string, now: number): boolean {
  if (!last) return false;
  if (last >= due) return true;
  const stored = barsOf(symbol).findLast((b) => !b.partial)?.time ?? "";
  if (last > stored) return true;
  noteUntraded(symbol, due, now);
  return false;
}

/** Both out of Yahoo's lists, so one close is the other to a few digits: half a cent would be a real move of the cheapest stocks. */
const isClose = (one: number, other: number) => Math.abs(one - other) <= 0.0005 * other;

/**
 * The day of a stock's last trade as `said`, or the one before `due` where that came with nothing but its close again, under a head
 * of an earlier day: so Yahoo lists in the night a day on which a stock didn't trade.
 */
function lastTradeOf(due: string, said: string | undefined, day: SparkDay | undefined, stored: readonly Bar[] = []): string | undefined {
  const last = stored.findLast((b) => !b.partial), before = sessionBefore(due);
  return day?.isBare && last?.time === before && isClose(day.price, last.close) ? before : said;
}

/** The session `due` of these stocks, 20 to a request. */
async function takeLatest(symbols: readonly string[], { due, now, client, progress }: { due: string; now: number; client: Client; progress?: Steps["progress"] }): Promise<Taken> {
  const taken: Taken = { got: 0, others: [], silent: [] };
  for (let at = 0; at < symbols.length; at += SPARK_MOST) {
    const some = symbols.slice(at, at + SPARK_MOST);
    const answer = (await (await client(sparkUrl(some.map(yahooName), Date.now()))).json()) as SparkAnswer;
    const days = readSpark(answer), last = lastTrades(answer, (time) => newYork(time).day);
    for (const symbol of some) {
      const day = days.get(yahooName(symbol)), kept = day && keptPrices(symbol);
      const bars = day && kept && withShortDay(kept.bars, due, newYork(day.at).day, day);
      if (!bars) taken[tradedOn(due, lastTradeOf(due, last.get(yahooName(symbol)), day, kept?.bars), symbol, now) ? "others" : "silent"].push(symbol);
      else {
        // Before its prices count as fetched now.
        NEW.run(symbol);
        saveBars(symbol, bars.slice(-KEPT));
        forgetUntraded(symbol);
        missing?.delete(symbol);
        taken.got++;
      }
    }
    if (symbols.length >= MANY) progress?.("closes", at + some.length, symbols.length);
  }
  // Only now it shows whether so many are said not to have traded that it can't be.
  awaitNone(untradedOn(due));
  return taken;
}

const wholeDays = () => new Map(db.prepare("SELECT p.symbol, coalesce(f.whole, date(p.fetched_at / 1000, 'unixepoch')) AS whole FROM prices p LEFT JOIN fetched f USING (symbol) WHERE p.bars IS NOT NULL")
  .all().map((r) => [String(r.symbol), String(r.whole)]));

/** Those with a dividend that may have come since theirs were last known. */
function payersOf(due: string): Set<string> {
  const rows = db.prepare("SELECT p.symbol, p.dividends, coalesce(f.events, date(p.fetched_at / 1000, 'unixepoch')) AS known FROM prices p LEFT JOIN fetched f USING (symbol) WHERE p.dividends IS NOT NULL AND p.dividends != '[]'").all();
  return new Set(rows.flatMap((r) => (mayHavePaid(JSON.parse(String(r.dividends)) as { date: string }[], String(r.known), due) ? [String(r.symbol)] : [])));
}

const OPEN = db.prepare("UPDATE prices SET fetched_at = ? WHERE symbol = ? AND outcome = 'failed'");
/** Where a stock couldn't be had, its days stay as they were, and an unsettled one mustn't pass for one fetched now. */
const stillOpen = (open: Lacks["open"]) => { for (const [symbol, { fetched }] of open) OPEN.run(fetched, symbol); };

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
export async function downloadAll(symbols: readonly string[], fetchHistory: (symbol: string) => Promise<History>, { since, held, progress, now = Date.now() }: Pick<Steps, "held" | "now"> & { since?: number; progress?(done: number, of: number): void } = {}): Promise<void> {
  let trouble: unknown = null, inARow = 0, left = 0;
  await download([...symbols], (symbol) => fetchHistory(symbol).then(
    (history) => { inARow = 0; noteFinal(symbol, now); return history; },
    (error: unknown) => { trouble = error; inARow = isNone(error) ? 0 : inARow + 1; throw error; },
  ), { since, held, progress: (done, of) => { left = of - done; progress?.(done, of); } });
  // One stock that fails is its own matter; so many in a row, or a stop before the end, aren't.
  if (inARow >= 25 || (inARow && left)) throw trouble as Error;
}

/** Asks for each stock by itself. A day that comes with less than what is stored doesn't take its place. */
export async function takeEach(symbols: readonly string[], all: ReadonlySet<string>, { whole, month, now }: Required<Pick<Steps, "whole" | "month" | "now">>, { progress, held }: Pick<Steps, "progress" | "held"> = {}) {
  await downloadAll(symbols, async (symbol) => {
    const stored = keptPrices(symbol)?.bars ?? [], isWhole = all.has(symbol), history = await (isWhole ? whole(symbol) : month(symbol)), today = newYork(now).day;
    FETCHED.run(symbol, isWhole ? today : "", today);
    const bars = keepWhole(history.bars, stored);
    if (bars.some((b) => !b.partial && b.time === dueSession(now))) missing?.delete(symbol);
    return { ...history, bars };
  }, { since: Infinity, held, now, progress: (done, of) => { if (of >= MANY) progress?.("days", done, of); } });
}

/**
 * Asks for the newest day of those among `symbols` that lack it though they have just been fetched, in the short form: that has it in
 * the hours of the night, too, in which the other leaves it out. Says for how many that changed anything.
 */
export async function takeMissing(symbols: Iterable<string>, { now = Date.now(), client = bulk }: Pick<Steps, "now" | "client"> = {}): Promise<number> {
  const due = dueSession(now), before = stillLacking(symbols, due, now);
  missing = new Set(before);
  if (currentSession(now) === due) await takeLatest(before, { due, now, client });
  if (missing.size) console.log(`Of ${missing.size} stocks the prices of ${due} are still to come: they're asked for again.`);
  return before.length - missing.size;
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
  const { found: lacks } = await allLacks(due), lost = lostDays(lacks.values(), symbols.length), never = withoutHours(), found: [string, string[]][] = [], pause = giveWay();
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

/** What to ask for of the session `due`. `left` aren't asked for by themselves where the short form says nothing of the day. `isQuick`: right after the close, before the prices are final. */
async function askingFor(symbols: readonly string[], due: string, now: number) {
  const { lacks, again, open } = await lacksOf(due, now), isQuick = !isFinal(due, now), noted = untradedOn(due);
  const known = new Set(db.prepare("SELECT symbol FROM prices").all().map((r) => String(r.symbol)));
  for (const symbol of symbols) if (!known.has(symbol)) lacks.set(symbol, { behind: Infinity, gaps: [] });
  const plan = planOf(symbols, lacks, currentSession(now) === due);
  const wanted = new Set(symbols.filter((s) => lacks.get(s)?.behind && !noted.has(s) && open.get(s)?.last !== due));
  missing = wanted;
  // Then it's the newest day alone, and quickly: who may have paid, the turn and the lost days wait for the final prices.
  if (isQuick) plan.waiting = [];
  else {
    const paying = payersOf(due);
    plan.month.push(...plan.latest.filter((s) => paying.has(s)));
    plan.latest = plan.latest.filter((s) => !paying.has(s));
  }
  return { plan, wanted, open, left: isQuick ? new Set(plan.latest) : again, isQuick, noted };
}

/**
 * Fetches what the stored prices of `symbols`, the most looked at first, lack up to the last closed session. A refusal
 * ends it with an error, and the next look goes on from what is there then. Says whether there was anything to fetch.
 */
export async function catchUp(symbols: readonly string[], { progress, held, ready, now = Date.now(), ...given }: Steps = {}): Promise<boolean> {
  const { client, ...single } = { ...fromYahoo, ...given }, due = dueSession(now), { plan, wanted, open, left, isQuick, noted } = await askingFor(symbols, due, now);
  const { got, others, silent } = await takeLatest(plan.latest, { due, now, client, progress });
  // One asked for before by itself gave nothing, so that isn't done again before the answer names the day.
  const alone = new Set([...plan.month, ...plan.all, ...others, ...silent.filter((s) => !left.has(s))]);
  const turn = isQuick ? [] : onTurn(symbols.filter((s) => !alone.has(s)), wholeDays(), newYork(now).day);
  const all = new Set([...plan.all, ...turn]), ask = (some: readonly string[]) => takeEach(some, all, { ...single, now }, { held, ...(alone.size >= MANY && { progress }) }).finally(() => stillOpen(open));
  // Many are days behind: their closes are there in minutes, and the days follow.
  if (alone.size >= MANY) await downloadCloses(symbols.filter((s) => alone.has(s)), { client, progress: (done, of) => progress?.("closes", done, of) });
  if (got || alone.size) ready?.();
  for (const symbol of await askFirst(plan.waiting, due, ask)) alone.add(symbol);
  console.log(`Prices up to ${due}: the latest day alone for ${got} stocks, ${alone.size} by themselves, ${turn.length} in their turn, ${plan.waiting.length} wait for a day that is lost.`);
  await ask([...symbols.filter((s) => alone.has(s)), ...turn.filter((s) => !alone.has(s))]);
  const late = await takeMissing(new Set([...wanted, ...alone, ...turn]), { now, client });
  // Who still has nothing of a lost day, as after a first start that was stopped before its end: also on a later day.
  const filled = isQuick ? 0 : await fillLost(symbols, { progress, now, client });
  const isNoted = untradedOn(due).size > noted.size;
  return !!(got || alone.size || turn.length || late || filled || isNoted);
}
