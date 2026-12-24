// The app at home gets each stock's settled volume by itself, once the evening's prices are there.
import assert from "node:assert/strict";
import { beforeEach, test } from "node:test";
import { barsOf } from "../src/server/bulk.ts";
import { db } from "../src/server/db.ts";
import { HttpError } from "../src/server/fetch.ts";
import { settleVolumes } from "../src/server/settle-volumes.ts";
import { PRICE_READING } from "../src/server/yahoo.ts";
import { closedAt, sessionBefore } from "../src/shared/calendar.ts";
import type { Bar, History } from "../src/shared/types.ts";
import { NOT_KNOWN } from "../src/shared/volume.ts";

const DUE = "2026-12-23", BEFORE = "2026-12-22", DAYS = [DUE], NAMES = Array.from({ length: 200 }, (_, i) => `S${i}`);
while (DAYS.length < 30) DAYS.unshift(sessionBefore(DAYS[0]!));
const now = () => closedAt(DUE) + 2 * 3_600_000;
const days = (open: readonly string[] = []): Bar[] => DAYS.map((time) => ({ time, open: 10, high: 11, low: 9, close: 10, volume: open.includes(time) ? NOT_KNOWN : 700 }));
const answer = (symbol: string, bars: Bar[]): History => ({ symbol, bars, splits: [], dividends: [], firstTradeDate: null, fetchedAt: "" });

let asked: string[] = [];
/** Yahoo with a settled volume for those that `has`. */
const yahoo = (has: (symbol: string) => boolean = () => true) => async (symbol: string) => {
  asked.push(symbol);
  return answer(symbol, days(has(symbol) ? [] : [DUE]));
};
function store(symbols: readonly string[], open: readonly string[]) {
  for (const symbol of symbols) db.prepare("INSERT OR REPLACE INTO prices (symbol, outcome, bars, fetched_at, splits, dividends, reading) VALUES (?, 'ok', ?, 5, '[]', '[]', ?)").run(symbol, JSON.stringify(days(open)), PRICE_READING);
}
const isSettled = (symbol: string) => barsOf(symbol).every((b) => b.volume === 700);
beforeEach(() => {
  asked = [];
  db.exec("DELETE FROM fetched; DELETE FROM prices");
  store(NAMES, [DUE]);
});

test("each stock without its volume is asked for once, in the order given, an unsettled day before as well", async () => {
  store(["S3"], []);
  store(["S4"], [BEFORE, DUE]);
  assert.equal(await settleVolumes(NAMES, { month: yahoo(), now }), 199);
  assert.deepEqual(asked, NAMES.filter((s) => s !== "S3"));
  assert.ok(NAMES.every(isSettled));
  assert.equal(await settleVolumes(NAMES, { month: yahoo(), now }), 0);
  assert.equal(asked.length, 199);
});

test("not before the prices are final", async () => {
  assert.equal(await settleVolumes(NAMES, { month: yahoo(), now: () => closedAt(DUE) + 20 * 60_000 }), 0);
  assert.deepEqual(asked, []);
});

test("while Yahoo has none, few are asked at each look, and nothing passes for a volume", async () => {
  assert.equal(await settleVolumes(NAMES, { month: yahoo(() => false), now }), 0);
  assert.equal(asked.length, 20);
  assert.equal(barsOf("S0").at(-1)!.volume, NOT_KNOWN);
  asked = [];
  assert.equal(await settleVolumes(NAMES, { month: yahoo(), now }), 200);
  assert.deepEqual(asked.slice(-20), NAMES.slice(0, 20), "those asked before come last");
});

test("where it has them for half of the stocks, each of those gets its own, and the others wait", async () => {
  const half = yahoo((s) => Number(s.slice(1)) % 2 === 0);
  assert.equal(await settleVolumes(NAMES, { month: half, now }), 100);
  asked = [];
  assert.equal(await settleVolumes(NAMES, { month: half, now }), 0);
  assert.equal(asked.length, 20, "not all of them again at each look");
});

test("a stock whose answer fails, says there's none or lacks the day keeps its price, and doesn't count as failed", async () => {
  const month = async (symbol: string) => {
    if (symbol === "S1") throw new HttpError(404, "none");
    if (symbol === "S2") throw new Error("broken");
    return symbol === "S5" ? answer(symbol, days().slice(0, -1)) : yahoo()(symbol);
  };
  assert.equal(await settleVolumes(NAMES, { month, now }), 197);
  for (const symbol of ["S1", "S2", "S5"]) assert.deepEqual([barsOf(symbol).length, barsOf(symbol).at(-1)!.volume], [30, NOT_KNOWN]);
  assert.equal(db.prepare("SELECT count(*) AS n FROM prices WHERE outcome <> 'ok'").get()!.n, 0);
});

test("without a connection it stops, and the next look goes on from there", async () => {
  let left = 50;
  const month = async (symbol: string) => { if (left-- <= 0) throw new Error("no connection"); return yahoo()(symbol); };
  await assert.rejects(settleVolumes(NAMES, { month, now }), /no connection/);
  assert.equal(NAMES.filter(isSettled).length, 50);
  assert.equal(await settleVolumes(NAMES, { month: yahoo(), now }), 150);
});

test("it makes way for a new session", async () => {
  const later = () => (asked.length >= 20 ? closedAt("2026-12-24") + 6 * 60_000 : now());
  assert.equal(await settleVolumes(NAMES, { month: yahoo(), now: later }), 20);
});

test("a price from right after the close doesn't pass for a final one, whatever goes wrong here", async () => {
  const early = closedAt(DUE) + 6 * 60_000;
  db.prepare("UPDATE prices SET fetched_at = ?").run(early);
  const month = async (symbol: string) => { if (symbol === "S0") return answer(symbol, days().slice(0, -1)); throw new Error("no connection"); };
  await assert.rejects(settleVolumes(NAMES.slice(0, 30), { month, now }).then((got) => { if (!got) throw new Error("no connection"); }), /no connection/);
  assert.equal(db.prepare("SELECT count(*) AS n FROM prices WHERE fetched_at = ? AND outcome = 'ok'").get(early)!.n, 200);
});

test("while the next session trades, its half day isn't stored, and one that is there doesn't stand in the way", async () => {
  const half: Bar = { time: "2026-12-24", open: 10, high: 11, low: 9, close: 10.5, volume: 90, partial: true };
  db.prepare("UPDATE prices SET bars = ? WHERE symbol = 'S7'").run(JSON.stringify([...days([DUE]), half]));
  const month = async (symbol: string) => answer(symbol, [...days(), half]);
  assert.equal(await settleVolumes(NAMES, { month, now: () => closedAt("2026-12-24") - 2 * 3_600_000 }), 200);
  assert.ok(NAMES.every((s) => barsOf(s).at(-1)!.time === DUE));
});

test("what came before a stop by an error is taken in at once", async () => {
  let left = 50, told = 0;
  const month = async (symbol: string) => { if (left-- <= 0) throw new Error("no connection"); return yahoo()(symbol); };
  await assert.rejects(settleVolumes(NAMES, { month, now, some: () => { told++; } }), /no connection/);
  assert.equal(told, 1);
});
