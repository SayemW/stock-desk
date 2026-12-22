import assert from "node:assert/strict";
import { test } from "node:test";
import { MAX_RULES, ruleKey, validRule } from "../src/shared/measures.ts";
import { READY_LISTS } from "../src/shared/ready-lists.ts";
import { checklistValue, describe } from "../src/web/screen-rules.ts";

test("every rule of the ready-made lists is one a screen could have, once in a list", () => {
  assert.equal(new Set(READY_LISTS.map((l) => l.id)).size, READY_LISTS.length);
  for (const { name, rules } of READY_LISTS) {
    assert.ok(rules.length && rules.length <= MAX_RULES);
    for (const rule of rules) assert.ok(validRule(rule) && describe(rule), `${name}: ${rule.measure}`);
    assert.equal(new Set(rules.map(ruleKey)).size, rules.length, name);
  }
});

test("a percentage is shown to one decimal", () => {
  assert.equal(checklistValue({ measure: "salesChange0", min: 20 }, 96.7361), "96.7%");
  assert.equal(checklistValue({ measure: "earnings", min: 80 }, 99), "99");
});
