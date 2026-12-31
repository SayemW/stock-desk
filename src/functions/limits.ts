// The most that one person, or one address, may ask for. The free host's calls are for everybody
// together, and nobody is to download the whole price store. A refused call still counts at the host:
// this keeps out what is too much of one, not a flood.
import { easternTime } from "../shared/eastern.ts";
import { HTTPException } from "hono/http-exception";
import { rows, type Database, type Row, type Statement } from "./d1.ts";

/** Calls a day. A heavy day, eight hours and a hundred stocks, takes about 770 (scripts/day-cost.ts). */
export const DAY_CALLS = 2000;
/** Different stocks a day. */
export const DAY_STOCKS = 1000;
/** Different past days a day: each has a price of every stock. */
export const DAY_PAST = 40;
/** Stocks in one request. */
export const MOST_STOCKS = 25;
/** Things changed a day in requests that take many. Each is a row written, and a day has 100,000 for all of us. */
export const DAY_THINGS = 5000;
/** Test messages a day, to see that alerts reach a device. */
export const DAY_TESTS = 10;
/** One call in so many is counted, as that many: a write for each would use up the database's day. */
const SAMPLE = 20;

/** Calls a day for live prices, about two tabs in view from morning to evening. */
export const DAY_LIVE = 12_000;
/** As `SAMPLE`, for these. */
const LIVE_SAMPLE = 50;
/** Of the 100,000 calls that the host gives all of us a day: from so many on, live prices are asked for less often, so many times. */
const SLOWER = [{ from: 80_000, times: 12 }, { from: 60_000, times: 3 }];

/** The host's own counter of calls a minute; how many is in its settings. */
export interface Limiter {
  limit(what: { key: string }): Promise<{ success: boolean }>;
}

export interface Limits {
  /** Both refuse with 429 where there were too many within a minute. */
  person(id: string): Promise<void>;
  address(from: string | undefined): Promise<void>;
  /** The same for a call for live prices; those of the day are counted, too. Says how many times slower the page should ask. */
  live(id: string): Promise<number>;
  /** Refuses with 429 where the person's day is used up. */
  day(person: string): Promise<void>;
  /** Counts the stocks whose files a person asks for, in one write; refuses all of them with 429 where they are too many. */
  stocks(person: string, symbols: readonly string[]): Promise<void>;
  /** Counts a past day, written as 2026-12-01, that a person opens; refuses with 429 where they are too many. */
  past(person: string, opened: string): Promise<void>;
  /** Counts the things that one request changes; refuses with 429 where they are too many. */
  things(person: string, n: number): Promise<void>;
  /** Counts a test message; refuses with 429 where they are too many. */
  test(person: string): Promise<void>;
}

/** With `Retry-After`, by which the page tells it from the host's own answer when everybody's day is used up. */
function tooMuch(error: string, seconds: number): never {
  throw new HTTPException(429, { res: Response.json({ error }, { status: 429, headers: { "cache-control": "no-store", "retry-after": String(seconds) } }) });
}

function refuse(status: 400 | 401, error: string): never {
  throw new HTTPException(status, { res: Response.json({ error }, { status, headers: { "cache-control": "no-store" } }) });
}

const SYMBOL = /^[\^A-Z][A-Z0-9.$-]{0,14}$/;
const DAY = 86_400_000;
/** The host's days begin at midnight UTC. */
export const dayOf = (now: number) => new Date(now).toISOString().slice(0, 10);

/** Counts the calls for live prices. */
function liveCount(db: Database, { minute, dayIsOver, now, random }: { minute(key: string): Promise<void>; dayIsOver(what: string): never; now(): number; random(): number }): Limits["live"] {
  /** What the last counted call for live prices found. In memory, so a person with too many is refused some calls late. */
  const found = { day: "", over: new Set<string>(), slower: 1 };
  return async (id) => {
    await minute(`live ${id}`);
    const day = dayOf(now());
    if (found.day !== day) Object.assign(found, { day, over: new Set(), slower: 1 });
    if (found.over.has(id)) dayIsOver("You have used up the live prices that one person can ask for in a day.");
    if (random() * LIVE_SAMPLE >= 1) return found.slower;
    const [counted, all] = await db.batch<Row>([
      db.prepare("INSERT INTO days (day, person, live) SELECT ?, id, ? FROM people WHERE id = ? ON CONFLICT DO UPDATE SET live = live + excluded.live RETURNING live").bind(day, LIVE_SAMPLE, id),
      db.prepare("SELECT sum(calls + live) n FROM days WHERE day = ?").bind(day),
    ]);
    if (Number(counted!.results[0]?.live ?? 0) >= DAY_LIVE) found.over.add(id);
    return (found.slower = SLOWER.find(({ from }) => Number(all!.results[0]?.n ?? 0) >= from)?.times ?? 1);
  };
}

/** Counts the test messages. */
const testCount = (db: Database, dayIsOver: (what: string) => never, now: () => number): Limits["test"] => async (person) => {
  const [counted] = await rows(db, `INSERT INTO days (day, person, tests) SELECT ?, id, 1 FROM people WHERE id = ?
    ON CONFLICT DO UPDATE SET tests = tests + 1 WHERE tests < ? RETURNING tests`, dayOf(now()), person, DAY_TESTS);
  if (!counted) dayIsOver(`One person can send ${DAY_TESTS} test messages a day.`);
};

/** What is written is only for an account that's still there: a ticket on another device outlives it by some minutes. */
export function makeLimits(db: Database, limiter: Limiter | undefined, { now = Date.now, random = Math.random } = {}): Limits {
  async function minute(key: string) {
    if (limiter && !(await limiter.limit({ key })).success) tooMuch("Too many requests. Please wait a minute.", 60);
  }
  const dayIsOver = (what: string) => tooMuch(`${what} It goes on at ${easternTime(now() - (now() % DAY) + DAY)}.`, Math.ceil((DAY - (now() % DAY)) / 1000));

  return {
    live: liveCount(db, { minute, dayIsOver, now, random }),
    async person(id) {
      await minute(`person ${id}`);
      if (random() * SAMPLE >= 1) return;
      await rows(db, "INSERT INTO days (day, person, calls) SELECT ?, id, ? FROM people WHERE id = ? ON CONFLICT DO UPDATE SET calls = calls + excluded.calls", dayOf(now()), SAMPLE, id);
    },
    address: (from) => minute(`address ${from ?? "unknown"}`),
    async day(person) {
      const [used] = await rows(db, "SELECT calls FROM days WHERE day = ? AND person = ?", dayOf(now()), person);
      if (Number(used?.calls ?? 0) >= DAY_CALLS) dayIsOver("You have used up what one person can ask for in a day.");
    },
    async stocks(person, asked) {
      const symbols = [...new Set(asked)], day = dayOf(now()), list = JSON.stringify(symbols);
      // More than one in a text would count as one.
      if (!symbols.length || symbols.length > MOST_STOCKS || !symbols.every((s) => SYMBOL.test(s))) refuse(400, `Choose a symbol, or up to ${MOST_STOCKS}.`);
      const [, , found] = await db.batch<{ all_in: number }>([
        db.prepare("INSERT INTO days (day, person) SELECT ?, id FROM people WHERE id = ? ON CONFLICT DO NOTHING").bind(day, person),
        db.prepare(`UPDATE days SET stocks = stocks + new.n, symbols = symbols || new.list
          FROM (SELECT count(*) n, group_concat(j.value, ' ') || ' ' list FROM days d, json_each(?3) j WHERE d.day = ?1 AND d.person = ?2 AND instr(d.symbols, ' ' || j.value || ' ') = 0) new
          WHERE day = ?1 AND person = ?2 AND new.n > 0 AND stocks + new.n <= ?4`).bind(day, person, list, DAY_STOCKS),
        db.prepare("SELECT NOT EXISTS (SELECT 1 FROM json_each(?3) j WHERE instr(symbols, ' ' || j.value || ' ') = 0) all_in FROM days WHERE day = ?1 AND person = ?2").bind(day, person, list),
      ]);
      if (!found!.results[0]) refuse(401, "Please sign in.");
      if (!found!.results[0].all_in) dayIsOver(`One person can open ${DAY_STOCKS} different stocks a day, and that would be more.`);
    },
    async past(person, opened) {
      const day = dayOf(now());
      const [, , found] = await db.batch<{ is_in: number }>([
        db.prepare("INSERT INTO days (day, person) SELECT ?, id FROM people WHERE id = ? ON CONFLICT DO NOTHING").bind(day, person),
        // Each takes eleven characters, after the first space.
        db.prepare("UPDATE days SET past = past || ?3 || ' ' WHERE day = ?1 AND person = ?2 AND instr(past, ' ' || ?3 || ' ') = 0 AND length(past) <= 11 * (?4 - 1) + 1").bind(day, person, opened, DAY_PAST),
        db.prepare("SELECT instr(past, ' ' || ?3 || ' ') > 0 is_in FROM days WHERE day = ?1 AND person = ?2").bind(day, person, opened),
      ]);
      if (!found!.results[0]) refuse(401, "Please sign in.");
      if (!found!.results[0].is_in) dayIsOver(`One person can open ${DAY_PAST} different past days a day, and that would be more.`);
    },
    async things(person, n) {
      const most = () => dayIsOver(`One person can change ${DAY_THINGS} things a day, and that would be more.`);
      if (n > DAY_THINGS) most();
      const [counted, there] = await db.batch<Row>([
        db.prepare(`INSERT INTO days (day, person, things) SELECT ?1, id, ?3 FROM people WHERE id = ?2
          ON CONFLICT DO UPDATE SET things = things + excluded.things WHERE things + excluded.things <= ?4 RETURNING things`).bind(dayOf(now()), person, n, DAY_THINGS),
        db.prepare("SELECT id FROM people WHERE id = ?").bind(person),
      ]);
      if (!there!.results.length) refuse(401, "Please sign in.");
      if (!counted!.results.length) most();
    },
    test: testCount(db, dayIsOver, now),
  };
}

/** Removes what was kept of the days before. */
export const pastDays = (db: Database, now = Date.now()): Statement => db.prepare("DELETE FROM days WHERE day < ?").bind(dayOf(now));

/** For deleting an account: with the days before gone, only today's can be left. */
export const forgetDays = (db: Database, person: string): Statement[] =>
  [pastDays(db), db.prepare("DELETE FROM days WHERE day >= ? AND person = ?").bind(dayOf(Date.now()), person)];
