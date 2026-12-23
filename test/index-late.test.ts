// The ratings go by the day the stocks' prices reach, also while Yahoo lacks that day of the S&P 500.
import assert from "node:assert/strict";
import { test } from "node:test";

const DAYS = ["2026-12-18", "2026-12-21", "2026-12-22"];
process.env.BULK = "0";
const { db } = await import("../src/server/db.ts");
const { storedDays, storedIndex } = await import("../src/server/refresh.ts");
const bar = (time: string) => ({ time, open: 1, high: 1, low: 1, close: 1, volume: 1 });
const keep = (key: string, value: unknown) =>
  db.prepare("INSERT OR REPLACE INTO cache (key, value, fetched_at) VALUES (?, ?, ?)").run(key, JSON.stringify(value), Date.now());

test("a day the index lacks still counts as a trading day, and gets no made-up close", async () => {
  keep("symbols", ["AAA", "BBB", "CCC"].map((symbol) => ({ symbol, name: symbol, exchange: "NYSE" })));
  const index = { symbol: "^GSPC", splits: [], firstTradeDate: null, fetchedAt: "", bars: ["2026-12-17", ...DAYS.slice(0, 2)].map(bar) };
  keep("history:2:^GSPC", index);
  for (const s of ["AAA", "BBB", "CCC"]) db.prepare("INSERT INTO prices (symbol, outcome, bars, fetched_at, splits) VALUES (?, 'ok', ?, 0, '[]')").run(s, JSON.stringify(DAYS.map(bar)));
  const stored = await storedIndex();
  assert.equal(stored.at(-1)!.time, "2026-12-21");
  assert.deepEqual((await storedDays(stored)).map((d) => d.time), ["2026-12-17", ...DAYS]);
  // With the day there, the index's own days are taken.
  assert.deepEqual((await storedDays([...stored, bar("2026-12-22")])).length, 4);
});
