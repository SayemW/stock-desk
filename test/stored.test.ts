import assert from "node:assert/strict";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";

process.env.DATA_DIR = mkdtempSync(join(tmpdir(), "stored-"));
process.env.BULK = "0";
const { bulkStatus, storedDay, tradedDays } = await import("../src/server/bulk.ts");
const { db } = await import("../src/server/db.ts");

test("with BULK=0, old stored prices are still enough to rank", async () => {
  const add = db.prepare("INSERT INTO prices (symbol, outcome, bars, fetched_at, splits) VALUES (?, 'ok', ?, 0, '[]')");
  const symbols = Array.from({ length: 200 }, (_, i) => `S${i}`);
  symbols.forEach((s, i) => add.run(s, JSON.stringify([{ time: i ? "2026-01-05" : "2026-01-06" }])));
  assert.equal(await storedDay(symbols), "2026-01-05");
  // Stocks no longer listed don't set the day.
  assert.equal(await storedDay(["S0"]), "2026-01-06");
  assert.equal(bulkStatus(symbols, false).complete, true);
  // A new listing doesn't take the rankings away, but a download that stopped part way does.
  assert.equal(bulkStatus([...symbols, "NEW"], false).complete, true);
  assert.equal(bulkStatus([...symbols, "A", "B", "C"], false).complete, false);
});

test("the trading days are those on which most stocks have a price, whatever the index lacks", () => {
  const add = db.prepare("INSERT INTO prices (symbol, outcome, bars, fetched_at, splits) VALUES (?, 'ok', ?, 0, '[]')");
  const bars = (...days: string[]) => JSON.stringify(days.map((time) => ({ time, close: 10, volume: 100 })));
  const days = ["2026-12-18", "2026-12-21", "2026-12-22"];
  for (const s of ["T1", "T2", "T3"]) add.run(s, bars(...days));
  // One with a day that was none, one that missed a day, and one that hasn't come to the last.
  add.run("T4", bars("2026-12-18", "2026-12-20", "2026-12-21", "2026-12-22"));
  add.run("T5", bars("2026-12-18", "2026-12-22"));
  add.run("T6", bars("2026-12-17", "2026-12-18"));
  assert.deepEqual(tradedDays(["T1", "T2", "T3", "T4", "T5", "T6"], "2026-12-22"), days);
  assert.deepEqual(tradedDays(["S1"], "2026-12-22"), []);
});
