import assert from "node:assert/strict";
import { test } from "node:test";
import { strengthText } from "../src/web/strength-label.ts";

test("the 12-month strength is the large one, with the others labelled under it", () => {
  assert.deepEqual(strengthText({ months12: 83, months6: 80, months3: 70 }), { large: "83", under: "3M 70  6M 80" });
});

test("a strength that's missing shows as a dash, and none at all writes nothing", () => {
  assert.deepEqual(strengthText({ months12: null, months6: null, months3: 95 }), { large: "—", under: "3M 95  6M —" });
  assert.equal(strengthText({ months12: null, months6: null, months3: null }), null);
  assert.equal(strengthText(null), null);
});
