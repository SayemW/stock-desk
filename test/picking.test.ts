import assert from "node:assert/strict";
import { test } from "node:test";
import { flagStore } from "../src/web/flags.ts";
import { picking } from "../src/web/picking.ts";

const ROWS = ["A", "B", "C", "D", "E"];
const now = (rows: ReturnType<typeof picking>) => ROWS.filter(rows.has).join("");

test("one more row, all between, every row and none", () => {
  const rows = picking();
  rows.turn("D");
  rows.turn("B");
  assert.equal(now(rows), "BD");
  rows.upTo("E", ROWS, "A");
  assert.equal(now(rows), "BCDE");
  rows.turn("D");
  assert.equal(now(rows), "BCE");
  rows.all(ROWS);
  assert.equal(now(rows), "ABCDE");
  rows.all(ROWS);
  assert.equal(rows.size, 0);
});

test("Shift begins at the open stock before any row was selected, or at the row itself", () => {
  const rows = picking();
  rows.upTo("B", ROWS, "D");
  assert.equal(now(rows), "BCD");
  rows.clear();
  rows.upTo("B", ROWS, "ELSEWHERE");
  assert.equal(now(rows), "B");
});

test("a row that isn't shown any more isn't selected either", () => {
  const rows = picking();
  rows.all(ROWS);
  rows.keep(["B", "D"]);
  assert.equal(now(rows), "BD");
});

test("many flags are set at once, and what they were can be put back", () => {
  const flags = flagStore('{"A":1,"B":2}');
  const before = flags.set(new Map([["A", 3], ["B", 0], ["C", 3]]));
  assert.equal(flags.text(), '{"A":3,"C":3}');
  flags.set(before);
  assert.deepEqual(["A", "B", "C"].map(flags.of), [1, 2, null]);
});
