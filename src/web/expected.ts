// When the evening's data can be expected, by what the host says with each answer about the newest night.
import { host } from "./files.ts";

/** What the host knows of the evening under way: whose data, and when it can be expected, in ms. */
export interface Expected { session: string; ratings: number | null; figures: number | null }

/** "2026-12-24 1798142000000 -": the session, its ratings and its figures. A dash is for what is there, or what nobody knows. */
export function expectedOf(said: string | null): Expected | null {
  const [, session, ratings, figures] = /^(\d{4}-\d\d-\d\d) (\d{13}|-) (\d{13}|-)$/.exec(said ?? "") ?? [], at = (text: string) => (text === "-" ? null : Number(text));
  return session ? { session, ratings: at(ratings!), figures: at(figures!) } : null;
}

/** The host names a time no longer once it has passed. It still says until when the evening was thought to take. */
export const passed = (known: Expected | null, now: number) => (known?.ratings && known.ratings <= now ? known : null);

let expected: Expected | null = null;
export const expectedNow = () => expected;
/** Each time the host says something else, and once for what it said before this was loaded. */
export function readExpected() {
  expected = expectedOf(host.said) ?? passed(expected, Date.now());
}
