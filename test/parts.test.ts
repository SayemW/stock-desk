import assert from "node:assert/strict";
import { test } from "node:test";
import { menuPlace } from "../src/web/menu.ts";
import { dragged, readParts } from "../src/web/parts.ts";

test("a part is kept with its size and whether it was put away; anything else in the storage is passed over", () => {
  assert.deepEqual(readParts({ table: { size: 240.4, away: true }, tree: {}, panel: { size: -3 }, strip: null, block: { size: "9", away: 1 } }), {
    table: { size: 240, away: true }, tree: { size: null, away: false }, panel: { size: null, away: false }, block: { size: null, away: false },
  });
  for (const raw of [null, 3, "x", [1]]) assert.deepEqual(readParts(raw), {});
});

test("a line stops at the least and the most, and well under the least the part is put away", () => {
  const table = { least: 90 };
  assert.deepEqual(dragged(300.4, table, 700), { size: 300, away: false });
  assert.deepEqual(dragged(900, table, 700), { size: 700, away: false });
  assert.deepEqual(dragged(60, table, 700), { size: 90, away: false });
  assert.deepEqual(dragged(40, table, 700), { size: null, away: true });
  assert.deepEqual(dragged(40, { least: 200, stays: true }, 700), { size: 200, away: false });
});

test("a menu opens under its button, and within the window", () => {
  const window = { width: 1000, height: 800 }, menu = { width: 200, height: 300 };
  const button = (left: number, top: number) => ({ left, right: left + 30, top, bottom: top + 25 });
  assert.deepEqual(menuPlace(button(100, 10), menu, window), { left: 100, top: 35 });
  assert.deepEqual(menuPlace(button(950, 10), menu, window), { left: 780, top: 35 });
  assert.deepEqual(menuPlace(button(100, 760), menu, window), { left: 100, top: 460 });
});
