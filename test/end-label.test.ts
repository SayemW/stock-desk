import assert from "node:assert/strict";
import { test } from "node:test";
import { clearBaseline, strengthText } from "../src/web/end-label.ts";

test("the RS Rating stands at the end of its line with its name, and nothing where there is none", () => {
  assert.deepEqual(strengthText(83), { words: "RS Rating", main: "83" });
  assert.equal(strengthText(null), null);
});

test("the text goes over the line's end, or under it, and never on a bar while there is room", () => {
  assert.equal(clearBaseline(200, 15, [[100, 150]], [4, 400]), 192);
  assert.equal(clearBaseline(200, 15, [[100, 190]], [4, 400]), 223);
  // Bars all around the end: the nearest free place.
  const at = clearBaseline(200, 15, [[100, 260]], [4, 400]);
  assert.ok(at - 15 > 260 && at < 290, String(at));
  assert.ok(clearBaseline(380, 15, [[300, 390]], [4, 390]) < 300);
  assert.equal(clearBaseline(200, 15, [[0, 400]], [4, 400]), 192);
  // The row of tools is in the way.
  assert.equal(clearBaseline(40, 15, [], [36, 400]), 63);
});
