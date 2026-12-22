import assert from "node:assert/strict";
import { test } from "node:test";
import { chartType } from "../src/web/chart-type.ts";

test("a kept chart type is used, and anything else means bars", () => {
  assert.equal(chartType("candles"), "candles");
  assert.equal(chartType("closes"), "closes");
  assert.equal(chartType(null), "bars");
  assert.equal(chartType(""), "bars");
  assert.equal(chartType("toString"), "bars");
});
