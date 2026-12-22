import assert from "node:assert/strict";
import { test } from "node:test";
import { strengthText } from "../src/web/end-label.ts";

test("one number stands at the end of the strength line, and nothing where there is none", () => {
  assert.equal(strengthText({ months12: 83, months6: 80, months3: 70 }), "83");
  assert.equal(strengthText({ months12: null, months6: null, months3: 95 }), "");
  assert.equal(strengthText(null), "");
});
