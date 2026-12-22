import { parseAmount, shortAmount } from "../src/web/screen-amount.ts";
import assert from "node:assert/strict";
import test from "node:test";
import { checklistValue, decodeRule, describe, stillKnown } from "../src/web/screen-rules.ts";
import { fields } from "../src/shared/screens.ts";
import { meets, ruleKey, validRule } from "../src/shared/measures.ts";

test("every legacy numeric screen migrates with inclusive limits and no storage mutation", () => {
  for (const field of Object.keys(fields)) {
    for (const op of [">=", "<="]) {
      const old = { field, op, value: 0 };
      const rule = decodeRule(Object.freeze(old));
      assert.ok(validRule(rule));
      assert.ok(meets(rule, 0));
      assert.equal(meets(rule, 1), op === ">=");
      assert.equal(meets(rule, -1), op === "<=");
      assert.equal(ruleKey(rule), ({ epsChange: "epsChange0", salesChange: "salesChange0", yearChange: "changeOver:12:m" } as Record<string, string>)[field] ?? field);
    }
  }
  assert.throws(() => decodeRule({ field: "invalid", op: ">=", value: 1 }));
});

test("descriptions distinguish periods, bounds, dates, grades and negative flags", () => {
  const rule = { measure: "vsAverage", n: 21, unit: "d", min: -5, max: 0 } as const;
  assert.match(describe(decodeRule(rule)), /21d.*-5% – 0%/);
  assert.match(describe(decodeRule({ ...rule, n: 50 })), /50d/);
  assert.match(describe(decodeRule({ measure: "pressure", grades: ["A", "B"] })), /A, B/);
  assert.match(describe(decodeRule({ measure: "lineHigh", is: false })), /No$/);
  assert.match(describe(decodeRule({ measure: "firstTrade", to: "2025-01-01" })), /≤ 2025-01-01/);
});

test("large screening amounts keep exact inclusive thresholds", () => {
  assert.equal(parseAmount("10B"), 10_000_000_000);
  assert.equal(parseAmount(" $1.001b "), 1_001_000_000);
  assert.equal(parseAmount("500M"), 500_000_000);
  assert.equal(parseAmount("0"), 0);
  for (const input of ["1Mfoo", "2 K K", "B", "10.2.5k"]) assert.ok(Number.isNaN(parseAmount(input)));
  for (const value of [10_000, 123_456_789, 1e12]) assert.equal(parseAmount(shortAmount(value)), value);
  assert.equal(describe({ measure: "marketValue", min: 1e10 }), "Market value · ≥ $10B");
});

test("Checklist marks rounded amounts while preserving exact screen limits", () => {
  const rule = { measure: "marketValue", min: 10e9 };
  assert.equal(checklistValue(rule, 765912545780.745), "≈ $765.91B");
  assert.equal(checklistValue(rule, 9999999999), "≈ $10B");
  assert.equal(meets(rule, 9999999999), false);
  assert.equal(checklistValue({ measure: "shares" }, 500e6), "500M shares");
  assert.equal(checklistValue({ measure: "avgVolume" }, 91234.56), "≈ 91.235K shares");
  assert.equal(checklistValue({ measure: "dollarVolume" }, 482913.2371428), "≈ $482.91K");
});

test("a saved screen loses its rule on the buy point and keeps the others", () => {
  const price = { measure: "price", min: 10 };
  assert.deepEqual(stillKnown([{ measure: "toPivot", max: 5 }, price, null]), [price, null]);
});
