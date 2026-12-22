// The most that one person, or one address, may ask for. The free host's calls are for everybody
// together, and nobody is to download the whole price store. A refused call still counts at the host:
// this keeps out what is too much of one, not a flood.
import { HTTPException } from "hono/http-exception";
import { rows, type Database, type Statement } from "./d1.ts";

/** Calls a day. A heavy day, eight hours and a hundred stocks, takes about 770 (scripts/day-cost.ts). */
export const DAY_CALLS = 2000;
/** Different stocks a day. */
export const DAY_STOCKS = 300;
/** One call in so many is counted, as that many: a write for each would use up the database's day. */
const SAMPLE = 20;

/** The host's own counter of calls a minute; how many is in its settings. */
export interface Limiter {
  limit(what: { key: string }): Promise<{ success: boolean }>;
}

export interface Limits {
  /** Both refuse with 429 where there were too many within a minute. */
  person(id: string): Promise<void>;
  address(from: string | undefined): Promise<void>;
  /** Refuses with 429 where the person's day is used up. */
  day(person: string): Promise<void>;
  /** Counts a stock that a person opens; refuses with 429 when it is one too many. */
  stock(person: string, symbol: string): Promise<void>;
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

/** What is written is only for an account that's still there: a ticket on another device outlives it by some minutes. */
export function makeLimits(db: Database, limiter: Limiter | undefined, { now = Date.now, random = Math.random } = {}): Limits {
  async function minute(key: string) {
    if (limiter && !(await limiter.limit({ key })).success) tooMuch("Too many requests. Please wait a minute.", 60);
  }
  const dayIsOver = (what: string) => tooMuch(`${what} It goes on at midnight UTC.`, Math.ceil((DAY - (now() % DAY)) / 1000));

  return {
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
    async stock(person, symbol) {
      // More than one in a text would count as one.
      if (!SYMBOL.test(symbol)) refuse(400, "Choose a symbol.");
      const day = dayOf(now()), one = ` ${symbol} `;
      const [, found] = await db.batch<{ open: number }>([
        db.prepare(`INSERT INTO days (day, person, stocks, symbols) SELECT ?, id, 1, ? FROM people WHERE id = ?
          ON CONFLICT DO UPDATE SET stocks = stocks + 1, symbols = symbols || substr(excluded.symbols, 2)
          WHERE stocks < ? AND instr(symbols, excluded.symbols) = 0`).bind(day, one, person, DAY_STOCKS),
        db.prepare("SELECT instr(symbols, ?) > 0 open FROM days WHERE day = ? AND person = ?").bind(one, day, person),
      ]);
      if (!found!.results[0]) refuse(401, "Please sign in.");
      if (!found!.results[0].open) dayIsOver(`You have opened ${DAY_STOCKS} different stocks today, the most there is for one person.`);
    },
  };
}

/** Removes what was kept of the days before. */
export const pastDays = (db: Database, now = Date.now()): Statement => db.prepare("DELETE FROM days WHERE day < ?").bind(dayOf(now));

/** For deleting an account: with the days before gone, only today's can be left. */
export const forgetDays = (db: Database, person: string): Statement[] =>
  [pastDays(db), db.prepare("DELETE FROM days WHERE day >= ? AND person = ?").bind(dayOf(Date.now()), person)];
