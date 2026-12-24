import assert from "node:assert/strict";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import type { History } from "../src/shared/types.ts";

process.env.DATA_DIR = mkdtempSync(join(tmpdir(), "stock-desk-"));
const { allBars, bulkStatus, covers, download, freshSince } = await import("../src/server/bulk.ts");
const { db } = await import("../src/server/db.ts");
const { HttpError } = await import("../src/server/fetch.ts");

const bar = { time: "2026-01-02", open: 1, high: 1, low: 1, close: 1, volume: 1 };
const history = (symbol: string): History => ({ symbol, bars: [bar], splits: [], dividends: [], firstTradeDate: null, fetchedAt: "" });

test("a failure leaves the set incomplete, and only it is tried again", async () => {
  const symbols = ["AAA", "BBB", "CCC", "DDD"];
  const asked: string[] = [];
  let broken = true;
  let slow = true;
  const source = async (symbol: string) => {
    asked.push(symbol);
    if (symbol === "BBB") throw new HttpError(404, "none");
    if (symbol === "CCC" && broken) throw new HttpError(500, "down");
    if (symbol === "DDD" && slow) {
      slow = false;
      throw new HttpError(429, "slow down");
    }
    return history(symbol);
  };
  await download(symbols, source, { pause: 1 });
  assert.deepEqual(bulkStatus(symbols, false), { expected: 4, loaded: 2, noData: 1, failed: 1, running: false, complete: false });
  broken = false;
  asked.length = 0;
  await download(symbols, source, { pause: 1 });
  assert.deepEqual(asked, ["CCC"]);
  assert.equal(bulkStatus(symbols, false).complete, true);
  assert.deepEqual([...allBars(symbols)].map(([s]) => s), ["AAA", "CCC", "DDD"]);
});

test("symbols no longer listed are left out, and a failed refresh shows", async () => {
  await download(["OLD", "NEW"], async (s) => history(s));
  assert.deepEqual([...allBars(["NEW"])].map(([s]) => s), ["NEW"]);
  db.prepare("UPDATE prices SET fetched_at = 0 WHERE symbol = 'NEW'").run();
  assert.equal(bulkStatus(["NEW"], false).complete, false);
  await download(["NEW"], async () => {
    throw new Error("offline");
  });
  const status = bulkStatus(["NEW"], false);
  assert.deepEqual([status.loaded, status.failed, status.complete], [0, 1, false]);
  assert.equal([...allBars(["NEW"])].length, 1);
});

test("when waiting doesn't help, the download stops rather than keep asking", async () => {
  let asked = 0;
  await download(["E1", "E2", "E3", "E4", "E5"], async () => {
    asked++;
    throw new HttpError(429, "slow down");
  }, { pause: 1 });
  assert.equal(asked, 4);
});

test("one stock in a hundred may be missing, and no more", () => {
  assert.ok(covers(5855, 5914) && !covers(5854, 5914));
  assert.ok(!covers(99, 101) && covers(1, 1) && !covers(0, 0));
});

test("counting the stocks doesn't read through their prices", () => {
  const plan = (sql: string) => String(db.prepare(`EXPLAIN QUERY PLAN ${sql}`).get()!.detail);
  assert.match(plan("SELECT symbol, outcome, fetched_at FROM prices"), /COVERING INDEX/);
  assert.match(plan("SELECT symbol FROM prices WHERE reading IS NOT 1"), /COVERING INDEX/);
});

test("prices from before a session's are final are fetched again then", async () => {
  const at = (time: string) => Date.parse(`2026-12-${time}:00Z`), iso = (now: number) => new Date(freshSince(now)).toISOString();
  // New York trades until 21:00 UTC, and until 18:00 on the 24th.
  assert.equal(iso(at("23T20:59")), "2026-12-23T08:59:00.000Z");
  assert.equal(iso(at("23T22:14")), "2026-12-23T10:14:00.000Z");
  assert.equal(iso(at("23T22:15")), "2026-12-23T22:15:00.000Z", "those from right after the close go too");
  assert.equal(iso(at("24T19:15")), "2026-12-24T19:15:00.000Z");
  assert.equal(iso(at("26T15:00")), "2026-12-26T03:00:00.000Z", "no session since");
});

test("told to slow down, it says when it goes on", async () => {
  let isSlow = true;
  const held: number[] = [], begun = Date.now();
  await download(["HELD"], async (symbol) => {
    if (isSlow) {
      isSlow = false;
      throw new HttpError(429, "slow down");
    }
    return history(symbol);
  }, { pause: 50, held: (error, until) => { assert.ok(error instanceof HttpError); held.push(until - begun); } });
  assert.equal(held.length, 1);
  assert.ok(held[0]! >= 50 && held[0]! < 5000);
});

test("over a weekend Friday's prices are the newest there can be", (t) => {
  const monday = Date.parse("2026-12-21T13:00:00Z");
  t.mock.method(Date, "now", () => monday);
  db.exec("DELETE FROM prices");
  const at = (time: string) => db.prepare("INSERT OR REPLACE INTO prices (symbol, outcome, bars, fetched_at) VALUES ('AAA', 'ok', '[]', ?)").run(Date.parse(time));
  at("2026-12-18T23:00:00Z");
  assert.equal(bulkStatus(["AAA"], false).complete, true);
  at("2026-12-18T21:30:00Z");
  assert.equal(bulkStatus(["AAA"], false).complete, false, "asked for before they were final");
});
