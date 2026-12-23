// What the night's scripts refuse before they begin. What they make is tested in ready-set, ready-past and past-online.
import assert from "node:assert/strict";
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { PARTS } from "../scripts/goals.ts";
import { judge, mustBeNew } from "../scripts/ready.ts";
import { readCount } from "../scripts/ready-past.ts";

test("a night only goes into a new folder or an empty one", () => {
  const folder = mkdtempSync(join(tmpdir(), "night-"));
  mustBeNew(folder);
  mustBeNew(join(folder, "none"));
  writeFileSync(join(folder, "mine"), "");
  assert.throws(() => mustBeNew(folder), /isn't empty/);
});

test("how many past days is a number typed in full", () => {
  assert.deepEqual(["1", "10", "250"].map(readCount), [1, 10, 250]);
  for (const text of ["", "0", "-1", "1.5", "ten", "1e9", "10 days", "Infinity"]) assert.throws(() => readCount(text), /how many days/, text);
});

test("one stock a little over its size is named and doesn't cost the night; twice the size or a missing file does", () => {
  const set = (stock: number) => ["first", "table", "market", "stock/KO", "stock/AAPL"].map((path) => ({ path, bytes: 9, zipped: path === "stock/KO" ? stock : 9 }));
  assert.deepEqual(judge(set(PARTS.stock)), { wrong: [], large: [] });
  const over = judge(set(PARTS.stock + 1));
  assert.deepEqual([over.wrong, over.large.length], [[], 1]);
  assert.match(over.large[0]!, /^stock\/KO has 15361 bytes/);
  assert.equal(judge(set(2 * PARTS.stock + 1)).wrong.length, 1);
  assert.deepEqual(judge(set(9).filter((f) => f.path !== "market")).wrong, ['no file for "market"']);
});
