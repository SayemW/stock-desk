// How much the app is used, in numbers for its owner: accounts, people active and visits. Nothing says
// who was here on which day, or what they looked at.
import { rows, type Database } from "./d1.ts";
import { beginsAt, newYork } from "../shared/calendar.ts";
import type { Part, Person } from "./sessions.ts";

/** After so long without a request, the next one begins another visit. */
const PAUSE = 30 * 60_000;
/** During a visit the time is written at most this often. */
const EVERY = 10 * 60_000;
const DAY = 86_400_000;

/** With a new account, one more is counted for the day, which is New York's. */
export const countMade: Part = (db) => [db.prepare("INSERT INTO visit_days (day, made) VALUES (?, 1) ON CONFLICT DO UPDATE SET made = made + 1").bind(newYork(Date.now()).day)];
export const forgetSeen: Part = (db, person) => [db.prepare("DELETE FROM seen WHERE person = ?").bind(person)];

export type Visits = (person: Person) => Promise<void>;

/** For each request that has asked the database who it is. */
export function makeVisits(db: Database, now = Date.now): Visits {
  return async ({ id, seen }) => {
    const at = now(), today = newYork(at).day, midnight = beginsAt(today);
    if (seen >= midnight && at - seen < EVERY) return;
    try {
      await db.batch([
        // Looks at the time again, as several requests may come at once. Who is here over midnight is active on both days.
        db.prepare(`INSERT INTO visit_days (day, active, visits)
          SELECT ?1, coalesce(s.last, 0) < ?3, coalesce(s.last, 0) <= ?4 FROM people p LEFT JOIN seen s ON s.person = p.id
          WHERE p.id = ?2 AND (coalesce(s.last, 0) < ?3 OR s.last <= ?4)
          ON CONFLICT DO UPDATE SET active = active + excluded.active, visits = visits + excluded.visits`).bind(today, id, midnight, at - PAUSE),
        db.prepare("INSERT INTO seen (person, last) SELECT id, ?2 FROM people WHERE id = ?1 ON CONFLICT DO UPDATE SET last = excluded.last WHERE last < excluded.last").bind(id, at),
      ]);
    } catch (error) {
      // Nobody is to wait or be refused for a count.
      console.error("Counting a visit:", (error as Error).name);
    }
  };
}

export interface DayNumbers { day: string; made: number; active: number; visits: number }
export interface Numbers { people: number; week: number; month: number; /** The last 30, today first. */ days: DayNumbers[] }

export async function readNumbers(db: Database, now = Date.now()): Promise<Numbers> {
  const today = Date.parse(newYork(now).day), days = Array.from({ length: 30 }, (_, i) => new Date(today - i * DAY).toISOString().slice(0, 10));
  const [all] = await rows(db, "SELECT (SELECT count(*) FROM people) people, count(CASE WHEN last > ? THEN 1 END) week, count(*) month FROM seen WHERE last > ?", now - 7 * DAY, now - 30 * DAY);
  const found = new Map((await rows(db, "SELECT day, made, active, visits FROM visit_days WHERE day >= ?", days.at(-1)!)).map((r) => [r.day, r]));
  const of = (day: string, what: string) => Number(found.get(day)?.[what] ?? 0);
  return {
    people: Number(all!.people), week: Number(all!.week), month: Number(all!.month),
    days: days.map((day) => ({ day, made: of(day, "made"), active: of(day, "active"), visits: of(day, "visits") })),
  };
}
