import assert from "node:assert/strict";
import test from "node:test";
import { validRules, type Rule } from "../src/shared/screens.ts";

const price: Rule = { field: "price", op: ">=", value: 10 };
const bar = (time: string, close: number) => ({ time, close, open: close, high: close, low: close, volume: 100 });

test("require a bounded set of known numeric rules", () => {
  assert.ok(validRules([price]));
  for (const input of [null, [], [null], Array(21).fill(price), [{ ...price, field: "constructor" }],
    [{ ...price, value: "10" }], [{ ...price, op: "==" }], [{ ...price, value: Infinity }]]) {
    assert.equal(validRules(input), false);
  }
});

test("the measures engine screens only current rows and reports counts after each migrated rule", async () => {
  const { mkdtempSync } = await import("node:fs");
  const { tmpdir } = await import("node:os");
  const { join } = await import("node:path");
  process.env.DATA_DIR = mkdtempSync(join(tmpdir(), "desk-screen-"));
  await import("../src/server/owners.ts");
  const { buildMeasures, measuresBuilder, screenStocks, values } = await import("../src/server/measures.ts");
  const { db } = await import("../src/server/db.ts");
  const { decodeRule } = await import("../src/web/screen-rules.ts");
  const yesterday = bar("2026-01-05", 20);
  const today = bar("2026-01-06", 10);
  const histories = { OLD: [yesterday], A: [yesterday, today], B: [today],
    C: [yesterday, { ...today, volume: 101 }], D: [yesterday], E: [] };
  const put = db.prepare("INSERT INTO prices (symbol, outcome, bars, fetched_at) VALUES (?, 'ok', ?, 0)");
  for (const [symbol, bars] of Object.entries(histories)) put.run(symbol, JSON.stringify(bars));
  await buildMeasures(Object.keys(histories).map(symbol => ({ symbol, name: symbol, exchange: "" })), []);
  const ranks = { prices: null, grades: null };
  const rules = [price, { field: "volume", op: "<=", value: 100 }, { field: "change", op: "<=", value: -50 }].map(decodeRule);
  const result = screenStocks({ rules }, ranks);
  assert.equal(result.asOf, today.time);
  assert.equal(result.total, 3);
  assert.deepEqual(result.after, [3, 2, 1]);
  assert.deepEqual(result.rows.map(r => r.symbol), ["A"]);
  const growth = decodeRule({ field: "epsChange", op: ">=", value: 0 });
  assert.deepEqual(screenStocks({ rules: [growth] }, ranks).rows, []);
  assert.equal(screenStocks({ rules: [] }, ranks).rows.length, 3);
  assert.throws(() => screenStocks({ rules: [price] }, ranks), /Invalid screen rules/);

  // The day before, beside the latest and without touching it.
  const day = measuresBuilder(["OLD", "A"].map(symbol => ({ symbol, name: symbol, exchange: "" })), new Map(), []);
  for (const symbol of ["OLD", "A"]) day.add(symbol, [yesterday]);
  const past = day.result();
  assert.deepEqual([screenStocks({ rules: [] }, ranks, past).asOf, screenStocks({ rules: [] }, ranks).asOf], [yesterday.time, today.time]);
  const close = (from?: typeof past) => values({ symbols: ["A"], ids: ["price"] }, ranks, from).rows[0]!.values.price;
  assert.deepEqual([close(past), close()], [20, 10]);
  db.close();
});
