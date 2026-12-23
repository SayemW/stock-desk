import assert from "node:assert/strict";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";

process.env.DATA_DIR = mkdtempSync(join(tmpdir(), "stored-"));
process.env.BULK = "0";
const { bulkStatus, storedDay } = await import("../src/server/bulk.ts");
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
