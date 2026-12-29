// The app at home shows an evening's volume as it comes, and gets each stock's final one by itself the next morning.
import assert from "node:assert/strict";
import { beforeEach, test } from "node:test";
import { barsOf } from "../src/server/bulk.ts";
import { downloadAll } from "../src/server/catch-up.ts";
import { db } from "../src/server/db.ts";
import { HttpError } from "../src/server/fetch.ts";
import { settleVolumes } from "../src/server/settle-volumes.ts";
import { PRICE_READING } from "../src/server/yahoo.ts";
import { closedAt, sessionBefore } from "../src/shared/calendar.ts";
import { mendedSession } from "../src/shared/catch-up.ts";
import type { Bar, History } from "../src/shared/types.ts";

const DUE = "2026-12-23", BEFORE = "2026-12-22", NEXT = "2026-12-24", DAYS = [DUE], NAMES = Array.from({ length: 200 }, (_, i) => `S${i}`);
while (DAYS.length < 30) DAYS.unshift(sessionBefore(DAYS[0]!));
const HOUR = 3_600_000, evening = () => closedAt(DUE) + 2 * HOUR, morning = () => Date.parse(`${NEXT}T09:00:00Z`);
/** Yahoo's final volume is 700, and lower or higher than what an evening had. */
const days = (early: Readonly<Record<string, number>> = {}): Bar[] => DAYS.map((time) => ({ time, open: 10, high: 11, low: 9, close: 10, volume: early[time] ?? 700 }));
const answer = (symbol: string, bars: Bar[]): History => ({ symbol, bars, splits: [], dividends: [], firstTradeDate: null, fetchedAt: "" });

let asked: string[] = [];
const month = async (symbol: string) => { asked.push(symbol); return answer(symbol, days()); };
/** The connection is gone after so many answers. */
const until = (left: number) => async (symbol: string) => { if (left-- <= 0) throw new Error("no connection"); return month(symbol); };
function store(symbols: readonly string[], early: Readonly<Record<string, number>>) {
  for (const symbol of symbols) db.prepare("INSERT OR REPLACE INTO prices (symbol, outcome, bars, fetched_at, splits, dividends, reading) VALUES (?, 'ok', ?, 5, '[]', '[]', ?)").run(symbol, JSON.stringify(days(early)), PRICE_READING);
}
const isSettled = (symbol: string) => barsOf(symbol).every((b) => b.volume === 700);
beforeEach(() => {
  asked = [];
  db.exec("DELETE FROM fetched; DELETE FROM final_volumes; DELETE FROM prices");
  store(NAMES, { [DUE]: 650 });
});

test("a day's volumes are final from three in New York the next morning", () => {
  assert.equal(mendedSession(Date.parse(`${NEXT}T07:59:00Z`)), BEFORE);
  assert.equal(mendedSession(Date.parse(`${NEXT}T08:00:00Z`)), DUE);
  assert.equal(mendedSession(Date.parse("2026-12-27T12:00:00Z")), NEXT, "on a Sunday");
});

test("in the morning each stock is asked for once, in the order given, and a volume that fell is taken too", async () => {
  store(["S4"], { [BEFORE]: 600, [DUE]: 900 });
  assert.equal(await settleVolumes(NAMES, { month, now: morning }), 200);
  assert.deepEqual(asked, NAMES);
  assert.ok(NAMES.every(isSettled));
  assert.equal(await settleVolumes(NAMES, { month, now: morning }), 0);
  assert.equal(asked.length, 200);
});

test("in the evening it asks for the day before where that was never done, and for the new day again the next morning", async () => {
  const early = async (symbol: string) => { asked.push(symbol); return answer(symbol, days({ [DUE]: 650 })); };
  store(NAMES, { [BEFORE]: 600, [DUE]: 640 });
  assert.equal(await settleVolumes(NAMES, { month: early, now: evening }), 200);
  assert.deepEqual(barsOf("S0").slice(-2).map((b) => b.volume), [700, 650]);
  assert.equal(await settleVolumes(NAMES, { month: early, now: evening }), 0, "once an evening");
  assert.equal(await settleVolumes(NAMES, { month, now: morning }), 200);
  assert.ok(NAMES.every(isSettled));
});

test("one that was asked for by itself in the morning for something else isn't asked for again", async () => {
  await downloadAll(NAMES.slice(0, 50), month, { since: Infinity, now: morning() });
  asked = [];
  assert.equal(await settleVolumes(NAMES, { month, now: morning }), 150);
  assert.deepEqual(asked, NAMES.slice(50));
});

test("not before the evening's prices are final", async () => {
  assert.equal(await settleVolumes(NAMES, { month, now: () => closedAt(DUE) + 20 * 60_000 }), 0);
  assert.deepEqual(asked, []);
});

test("while Yahoo's answers lack the day, few are asked at each look, and those come last at the next", async () => {
  const without = async (symbol: string) => { asked.push(symbol); return answer(symbol, days().slice(0, -1)); };
  assert.equal(await settleVolumes(NAMES, { month: without, now: morning }), 0);
  assert.equal(asked.length, 20);
  assert.equal(barsOf("S0").at(-1)!.volume, 650);
  asked = [];
  assert.equal(await settleVolumes(NAMES, { month, now: morning }), 200);
  assert.deepEqual(asked.slice(-20), NAMES.slice(0, 20));
});

test("a stock whose answer fails, says there's none or lacks the day keeps its price, and doesn't count as failed", async () => {
  const some = async (symbol: string) => {
    if (symbol === "S1") throw new HttpError(404, "none");
    if (symbol === "S2") throw new Error("broken");
    return symbol === "S5" ? answer(symbol, days().slice(0, -1)) : month(symbol);
  };
  // The one that has none isn't waited for.
  assert.equal(await settleVolumes(NAMES, { month: some, now: morning }), 198);
  for (const symbol of ["S1", "S2", "S5"]) assert.deepEqual([barsOf(symbol).length, barsOf(symbol).at(-1)!.volume], [30, 650]);
  assert.equal(db.prepare("SELECT count(*) AS n FROM prices WHERE outcome <> 'ok'").get()!.n, 0);
  asked = [];
  assert.equal(await settleVolumes(NAMES, { month, now: morning }), 2);
  assert.deepEqual(asked, ["S2", "S5"]);
});

test("without a connection it stops, what came is taken in at once, and the next look goes on from there", async () => {
  let told = 0;
  await assert.rejects(settleVolumes(NAMES, { month: until(50), now: morning, some: () => { told++; } }), /no connection/);
  assert.equal(told, 1);
  assert.equal(NAMES.filter(isSettled).length, 50);
  assert.equal(await settleVolumes(NAMES, { month, now: morning }), 150);
});

test("what is published meanwhile can be taken between two parts, and none is asked for until that's done", async () => {
  const at: number[] = [];
  const between = async () => { at.push(asked.length); await new Promise((done) => { setTimeout(done, 5); }); at.push(asked.length); };
  assert.equal(await settleVolumes(NAMES, { month, now: morning, between }), 200);
  assert.deepEqual(at, [20, 20, 120, 120, 200, 200]);
});

test("it makes way for a new session", async () => {
  const later = () => (asked.length >= 20 ? closedAt(NEXT) + 21 * 60_000 : morning());
  assert.equal(await settleVolumes(NAMES, { month, now: later }), 20);
});

test("a price from right after the close doesn't pass for a final one, whatever goes wrong here", async () => {
  const early = closedAt(DUE) + 21 * 60_000;
  db.prepare("UPDATE prices SET fetched_at = ?").run(early);
  const some = async (symbol: string) => { if (symbol === "S0") return answer(symbol, days().slice(0, -1)); throw new Error("no connection"); };
  await assert.rejects(settleVolumes(NAMES.slice(0, 30), { month: some, now: morning }).then((got) => { if (!got) throw new Error("no connection"); }), /no connection/);
  assert.equal(db.prepare("SELECT count(*) AS n FROM prices WHERE fetched_at = ? AND outcome = 'ok'").get(early)!.n, 200);
});

test("while the next session trades, its half day isn't stored, and one that is there doesn't stand in the way", async () => {
  const half: Bar = { time: NEXT, open: 10, high: 11, low: 9, close: 10.5, volume: 90, partial: true };
  db.prepare("UPDATE prices SET bars = ? WHERE symbol = 'S7'").run(JSON.stringify([...days({ [DUE]: 650 }), half]));
  const some = async (symbol: string) => answer(symbol, [...days(), half]);
  assert.equal(await settleVolumes(NAMES, { month: some, now: () => closedAt(NEXT) - 2 * HOUR }), 200);
  assert.ok(NAMES.every((s) => barsOf(s).at(-1)!.time === DUE));
});
