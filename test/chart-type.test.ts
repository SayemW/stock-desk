import assert from "node:assert/strict";
import { test } from "node:test";
import { chartType, coloured } from "../src/web/chart-type.ts";

test("a kept chart type is used, and anything else means bars", () => {
  assert.equal(chartType("candles"), "candles");
  assert.equal(chartType("closes"), "closes");
  assert.equal(chartType(null), "bars");
  assert.equal(chartType(""), "bars");
  assert.equal(chartType("toString"), "bars");
});

test("a bar has the colour of the change since the close before, not since its open", () => {
  const bars = [{ open: 10, close: 11 }, { open: 9, close: 10 }, { open: 12, close: 11 }];
  const colors = { up: "up", down: "down" };
  assert.deepEqual(coloured(bars, null, colors).map((b) => b.color), ["up", "down", "up"]);
  assert.deepEqual(coloured(bars, 12, colors).map((b) => b.color), ["down", "down", "up"]);
});
