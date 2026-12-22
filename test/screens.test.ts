import assert from "node:assert/strict";
import test from "node:test";
import { matches, screenBuilder, validRules, type Rule } from "../src/shared/screens.ts";

const price: Rule = { field: "price", op: ">=", value: 10 };
const bar = (time: string, close: number) => ({ time, close, open: close, high: close, low: close, volume: 100 });

test("require a bounded set of known numeric rules", () => {
  assert.ok(validRules([price]));
  for (const input of [null, [], [null], Array(21).fill(price), [{ ...price, field: "constructor" }],
    [{ ...price, value: "10" }], [{ ...price, op: "==" }], [{ ...price, value: Infinity }]]) {
    assert.equal(validRules(input), false);
  }
});

test("apply all rules inclusively on the latest day regardless of insertion order", () => {
  const builder = screenBuilder();
  const yesterday = bar("2026-01-05", 20);
  const today = bar("2026-01-06", 10);
  builder.add("OLD", "", [yesterday]);
  builder.add("A", "", [yesterday, today]);
  builder.add("B", "", [today]);
  builder.add("C", "", [{ ...today, volume: 101 }]);
  builder.add("D", "", [yesterday]);
  builder.add("E", "", []);
  const result = builder.run([price, { field: "volume", op: "<=", value: 100 }]);
  assert.equal(result.asOf, today.time);
  assert.equal(result.covered, 3);
  assert.deepEqual(result.rows.map(r => r.symbol), ["A", "B"]);
  assert.deepEqual(builder.run([{ field: "change", op: "<=", value: -50 }]).rows.map(r => r.symbol), ["A"]);
  assert.equal(matches(price, null), null);
  assert.equal(matches(price, Infinity), null);
});
