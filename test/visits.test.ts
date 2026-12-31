// The numbers for the owner: what counts as a visit, and what is kept of whom.
import assert from "node:assert/strict";
import { test } from "node:test";
import { numbersPage } from "../src/functions/numbers.ts";
import { sessionsIn } from "../src/functions/sessions.ts";
import { countMade, forgetSeen, makeVisits, readNumbers } from "../src/functions/visits.ts";
import { testD1 } from "./d1.ts";

const MINUTE = 60_000, HOUR = 60 * MINUTE, DAY = 24 * HOUR, NOON = Date.parse("2026-12-22T12:00:00Z");

function open(...ids: string[]) {
  const { d1, sqlite } = testD1(), clock = { at: NOON }, count = makeVisits(d1, () => clock.at);
  for (const id of ids) sqlite.prepare("INSERT INTO people (id, google, name) VALUES (?, ?, ?)").run(id, id, id);
  const seenOf = (id: string) => Number(sqlite.prepare("SELECT last FROM seen WHERE person = ?").get(id)?.last ?? 0);
  return {
    d1, sqlite, seenOf,
    /** A request, with what the check of the session has just read. */
    ask: (id: string, at: number, seen = seenOf(id)) => { clock.at = at; return count({ id, name: id, isOwner: false, seen }); },
    today: async (at: number) => (await readNumbers(d1, at)).days[0],
  };
}

test("a visit begins after half an hour without a request, and somebody counts once a day as active", async () => {
  const { ask, today } = open("1", "2");
  for (const minutes of [0, 5, 20, 45, 70]) await ask("1", NOON + minutes * MINUTE);
  assert.deepEqual(await today(NOON), { day: "2026-12-22", made: 0, active: 1, visits: 1 });
  await ask("1", NOON + 101 * MINUTE);
  await ask("2", NOON + 101 * MINUTE);
  assert.deepEqual(await today(NOON), { day: "2026-12-22", made: 0, active: 2, visits: 3 });
});

test("several requests at once are one visit, and within ten minutes nothing is written", async () => {
  const { ask, today, seenOf } = open("1");
  await Promise.all([0, 1, 2].map((ms) => ask("1", NOON + ms, 0)));
  assert.equal((await today(NOON))!.visits, 1);
  const before = seenOf("1");
  await ask("1", NOON + 9 * MINUTE);
  assert.equal(seenOf("1"), before);
  await ask("1", NOON + 11 * MINUTE);
  assert.equal(seenOf("1"), NOON + 11 * MINUTE);
});

test("who is here over New York's midnight is active on both days, in one visit", async () => {
  const { ask, d1 } = open("1"), midnight = Date.parse("2026-12-23T05:00:00Z");
  for (const minutes of [-4, 1, 12]) await ask("1", midnight + minutes * MINUTE);
  const [second, first] = (await readNumbers(d1, midnight + HOUR)).days;
  assert.deepEqual([first!.active, first!.visits, second!.active, second!.visits], [1, 1, 1, 0]);
});

test("the last 7 and 30 days, and 30 lines also where nobody came", async () => {
  const { ask, d1 } = open("1", "2", "3", "4");
  await ask("1", NOON - 40 * DAY);
  await ask("2", NOON - 20 * DAY);
  await ask("3", NOON - 2 * DAY);
  const { days, ...top } = await readNumbers(d1, NOON);
  assert.deepEqual(top, { people: 4, week: 1, month: 2 });
  assert.deepEqual([days.length, days[2]!.active, days[20]!.active, days[29]!.day], [30, 1, 1, "2026-11-23"]);
});

test("deleting an account takes its time along; the day's sums stay; nothing is counted for it later", async () => {
  const { d1, sqlite, ask, seenOf } = open();
  const sessions = sessionsIn(d1, "", { starting: [countMade], forgetting: [forgetSeen] }), person = (await sessions.find(await sessions.begin({ google: "1", name: "Ann" }, "")))!;
  assert.equal(person.seen, 0);
  await ask(person.id, Date.now());
  await sessions.forget(person.id);
  assert.equal(seenOf(person.id), 0);
  await ask(person.id, Date.now());
  assert.deepEqual(sqlite.prepare("SELECT made, active, visits FROM visit_days").all().map((r) => ({ ...r })), [{ made: 1, active: 1, visits: 1 }]);
  assert.equal(sqlite.prepare("SELECT count(*) n FROM seen").get()!.n, 0);
});

test("a count that fails stops nobody", async (t) => {
  const said = t.mock.method(console, "error", () => {}), { sqlite, ask } = open("1");
  sqlite.exec("DROP TABLE visit_days");
  await ask("1", NOON);
  assert.equal(said.mock.callCount(), 1);
});

test("the page shows the numbers", async () => {
  const { ask, d1 } = open("1");
  await ask("1", NOON);
  const page = String(await numbersPage(await readNumbers(d1, NOON)));
  assert.match(page, /Signed up in total<\/td><td>1</);
  assert.match(page, /<title>22 Dec: 1 active, 1 visit<\/title>/);
  assert.match(page, /22 Dec<\/td><td>0<\/td><td>1<\/td><td>1</);
  assert.doesNotMatch(page, /NaN|undefined|&lt;/);
});
