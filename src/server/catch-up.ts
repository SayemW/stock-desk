// Brings the stored prices of the app at home up to date with as few requests as it takes. What a stock needs is
// read from its stored days each time, so it doesn't matter where the last run stopped.
import { download, freshSince, keptPrices, saveBars, SETTLED } from "./bulk.ts";
import { db } from "./db.ts";
import { giveWay } from "./give-way.ts";
import { bulk, PRICE_READING, recentHistory, updatedHistory } from "./yahoo.ts";
import { lastClosedSession, newYork } from "../shared/calendar.ts";
import { lastSessions, needOf, onTurn, withShortDay, type Need } from "../shared/catch-up.ts";
import { KEPT } from "../shared/past-day.ts";
import { readSpark, SPARK_MOST, sparkUrl, yahooName, type SparkAnswer } from "../shared/spark.ts";
import type { Bar, History } from "../shared/types.ts";

// When a stock was last fetched whole, and up to when its splits and dividends are known. Without a row, since its prices were fetched.
db.exec("CREATE TABLE IF NOT EXISTS fetched (symbol TEXT PRIMARY KEY, whole TEXT NOT NULL, events TEXT NOT NULL)");

type Client = (url: string) => Promise<Response>;

/** The session that all should reach by now. */
export const dueSession = (now = Date.now()) => lastClosedSession(now, SETTLED);

/** What each stock needs, in the order given; left out are those that need nothing, or were asked for in vain since the close. */
export async function needs(symbols: readonly string[], due: string, now = Date.now()): Promise<Map<string, Need>> {
  const sessions = lastSessions(due), found = new Map<string, Need | null>(), pause = giveWay(), since = freshSince(now);
  for (const row of db.prepare("SELECT symbol, outcome, bars, reading, fetched_at FROM prices").iterate()) {
    const need = row.bars && row.reading === PRICE_READING ? needOf(JSON.parse(String(row.bars)) as Bar[], sessions) : "all";
    const isAsked = Number(row.fetched_at) > since && row.outcome !== "failed";
    found.set(String(row.symbol), isAsked ? null : need);
    await pause();
  }
  return new Map(symbols.flatMap((s) => { const need = found.has(s) ? found.get(s)! : "all"; return need ? [[s, need] as const] : []; }));
}

/** The latest session of these stocks, 20 to a request. Returns those that it can't be put after, which have to be fetched themselves. */
async function takeLatest(symbols: readonly string[], due: string, client: Client): Promise<string[]> {
  const others: string[] = [];
  for (let at = 0; at < symbols.length; at += SPARK_MOST) {
    const some = symbols.slice(at, at + SPARK_MOST);
    const days = readSpark((await (await client(sparkUrl(some.map(yahooName), Date.now()))).json()) as SparkAnswer);
    for (const symbol of some) {
      const day = days.get(yahooName(symbol)), kept = day && keptPrices(symbol);
      const bars = day && kept && withShortDay(kept.bars, due, newYork(day.at).day, day);
      if (bars) saveBars(symbol, bars.slice(-KEPT));
      else others.push(symbol);
    }
  }
  return others;
}

const say = db.prepare("INSERT INTO fetched VALUES (?, ?, ?) ON CONFLICT (symbol) DO UPDATE SET whole = coalesce(nullif(excluded.whole, ''), whole), events = excluded.events");

const wholeDays = () => new Map(db.prepare("SELECT p.symbol, coalesce(f.whole, date(p.fetched_at / 1000, 'unixepoch')) AS whole FROM prices p LEFT JOIN fetched f USING (symbol) WHERE p.bars IS NOT NULL").all().map((r) => [String(r.symbol), String(r.whole)]));

/** Up to which day each stock's dividends are known, where that isn't its latest. */
export const eventsUntil = () => new Map(db.prepare("SELECT symbol, events FROM fetched").all().map((r) => [String(r.symbol), String(r.events)]));

interface Asked { client?: Client; whole?(symbol: string): Promise<History>; month?(symbol: string): Promise<History>; now?: number; progress?(done: number, total: number): void }

/**
 * Fetches what the stored prices of `symbols`, the most looked at first, lack up to the last closed session. A refusal
 * ends it, and the next look goes on from there.
 */
export async function catchUp(symbols: readonly string[], { client = bulk, now = Date.now(), progress,
  whole = (symbol) => recentHistory(symbol, keptPrices(symbol)), month = (symbol) => updatedHistory(symbol, keptPrices(symbol)) }: Asked = {}): Promise<void> {
  const due = dueSession(now), needed = await needs(symbols, due, now), of = (need: Need) => symbols.filter((s) => needed.get(s) === need);
  const latest = of("day");
  let others: string[] = [];
  try {
    others = await takeLatest(latest, due, client);
  } catch (error) {
    console.error("The latest day stopped on the way:", (error as Error).message);
    return;
  }
  const single = new Set([...of("month"), ...others]), all = new Set([...of("all"), ...onTurn(symbols.filter((s) => !needed.has(s) || needed.get(s) === "day"), wholeDays(), due)]);
  const queue = symbols.filter((s) => single.has(s) || all.has(s));
  console.log(`Catching up to ${due}: the latest day of ${latest.length - others.length} stocks, a month of ${single.size}, all of ${all.size}.`);
  await download(queue, async (symbol) => {
    const history = await (all.has(symbol) ? whole(symbol) : month(symbol));
    say.run(symbol, all.has(symbol) ? due : "", due);
    return history;
  }, { since: Date.now(), progress });
}
