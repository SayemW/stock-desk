import assert from "node:assert/strict";
import test from "node:test";
import { decodeRule, describe } from "../src/web/screen-rules.ts";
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
  assert.match(describe(decodeRule(rule)), /21d.*-5 – 0/);
  assert.match(describe(decodeRule({ ...rule, n: 50 })), /50d/);
  assert.match(describe(decodeRule({ measure: "pressure", grades: ["A", "B"] })), /A, B/);
  assert.match(describe(decodeRule({ measure: "lineHigh", is: false })), /No$/);
  assert.match(describe(decodeRule({ measure: "firstTrade", to: "2025-01-01" })), /≤ 2025-01-01/);
});
