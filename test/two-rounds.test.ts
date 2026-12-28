// The app at home soon after the close, and once more when the prices are final.
import assert from "node:assert/strict";
import { beforeEach, test, type TestContext } from "node:test";
import { catchUp, dueSession, lacking } from "../src/server/catch-up.ts";
import { barsOf, bulkStatus } from "../src/server/bulk.ts";
import { db } from "../src/server/db.ts";
import { HttpError } from "../src/server/fetch.ts";
import { closedAt } from "../src/shared/calendar.ts";
import { anew, atNight, DUE, isRight, lastDays, NAMES, past, payer, seconds, seen, steps, store, yahoo } from "./made-up-home.ts";

beforeEach(anew);

/** Looks so long after the close, with the clock of the store there too. Gives what was asked. */
async function lookAt(t: TestContext, minutes: number, given: object = {}) {
  t.mock.method(Date, "now", () => past(minutes));
  seen.asked = [];
  await catchUp(NAMES, { ...steps, now: past(minutes), ...given });
  return seen.asked;
}
/** The closing auction of some comes late. */
const moveCloses = () => { for (const symbol of NAMES.slice(0, 10)) yahoo.set(symbol, yahoo.get(symbol)!.map((b) => (b.time === DUE ? { ...b, close: b.close + 0.5, volume: b.volume * 2 } : b))); };

test("twenty minutes after the close the new day comes in the short form alone, and all of it once more when it's final", async (t) => {
  store("2026-12-22");
  payer("C39");
  assert.equal(dueSession(past(19)), "2026-12-22");
  assert.deepEqual([await lookAt(t, 21), lastDays(NAMES), lacking()], [["latest 20", "latest 20"], [DUE], 0]);
  assert.deepEqual(await lookAt(t, 66), [], "not again before it's final");
  moveCloses();
  const second = await lookAt(t, 76);
  assert.deepEqual([second.filter((a) => a.startsWith("latest")).length, second.includes("month C39"), second.filter((a) => a.startsWith("whole")).length], [2, true, 2]);
  NAMES.forEach(isRight);
  assert.deepEqual(await lookAt(t, 140), []);
});

test("where the final prices can't be had, those from soon after the close stay, count, and are asked for again", async (t) => {
  store("2026-12-22");
  payer("C3");
  await lookAt(t, 21);
  moveCloses();
  await assert.rejects(lookAt(t, 76, { client: async () => { throw new HttpError(429, "refused"); } }), /refused/);
  assert.deepEqual([lastDays(NAMES), lacking(), bulkStatus(NAMES, false, lacking()).complete], [[DUE], 0, true]);
  // The payer comes by itself, and fails.
  await lookAt(t, 91, { month: async () => { throw new Error("no answer"); } });
  assert.notEqual(barsOf("C3").at(-1)!.close, yahoo.get("C3")!.at(-1)!.close);
  await lookAt(t, 106);
  NAMES.forEach(isRight);
});

test("what was fetched whole before the prices were final is asked for once more, too", async (t) => {
  store(DUE);
  db.prepare("UPDATE prices SET fetched_at = ?").run(past(30));
  moveCloses();
  const got = await lookAt(t, 80);
  assert.equal(got.filter((a) => a.startsWith("latest")).length, 2);
  NAMES.forEach(isRight);
});

test("one that didn't trade is left alone soon after the close, and one that split comes by itself", async (t) => {
  store("2026-12-22");
  yahoo.set("C7", yahoo.get("C7")!.map((b) => ({ ...b, close: b.close / 4, high: b.high / 4, low: b.low / 4 })));
  const night = atNight(["C8"]);
  assert.deepEqual(await lookAt(t, 21, { client: night.client }), ["latest 20", "latest 20", "month C7"]);
  assert.equal(lacking(), 0);
});

test("an app closed after the first round has that day once more with the next one, its volume too", async (t) => {
  const whole = new Map(yahoo), before = "2026-12-22", minutes = (closedAt(before) - closedAt(DUE)) / 60_000;
  store("2026-12-21");
  // What there is 21 minutes after the close: the closes are right, and half of the volume is in.
  for (const [symbol, bars] of whole) yahoo.set(symbol, bars.filter((b) => b.time <= before).map((b) => (b.time === before ? { ...b, volume: b.volume / 2 } : b)));
  seconds.close = closedAt(before) / 1000;
  await lookAt(t, minutes + 21);
  assert.equal(barsOf("C0").at(-1)!.volume, whole.get("C0")!.at(-2)!.volume / 2);
  for (const [symbol, bars] of whole) yahoo.set(symbol, bars);
  seconds.close = closedAt(DUE) / 1000;
  for (const minutes of [21, 80]) await lookAt(t, minutes);
  NAMES.forEach(isRight);
});
