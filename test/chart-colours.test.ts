import assert from "node:assert/strict";
import { test } from "node:test";
import { BACKGROUND, MARKET, OURS, readColours } from "../src/web/chart-colours.ts";
import { contrast, distance, EYE_NAMES } from "./colours.ts";

test("the measures agree with known values", () => {
  assert.equal(contrast("#000000", "#ffffff"), 21);
  assert.ok(Math.abs(distance("#000000", "#ffffff", "usual") - 100) < 0.01);
  assert.ok(distance("#c04040", "#5a7a10", "no red") < distance("#c04040", "#5a7a10", "usual"));
});

test("no two of the chart's lines can be mistaken for one another, whatever colours one sees", () => {
  const all = Object.entries({ ...OURS, market: MARKET });
  for (const eye of EYE_NAMES) {
    for (const [i, [one, a]] of all.entries()) {
      // 8 is the least for lines that touch.
      for (const [other, b] of all.slice(i + 1)) assert.ok(distance(a, b, eye) >= 10, `${one} and ${other}, ${eye}: ${distance(a, b, eye).toFixed(1)}`);
    }
  }
});

test("the bars stand out most, then the lines, then the S&P 500", () => {
  const against = (color: string) => contrast(color, BACKGROUND);
  for (const bar of [OURS.up, OURS.down]) assert.ok(against(bar) >= 4.5);
  for (const line of [OURS.short, OURS.long, OURS.strength]) assert.ok(against(line) >= 3);
  assert.ok(against(MARKET) < 3 && against(MARKET) > 1.8);
});

test("kept colours are used, and ours where one isn't right", () => {
  assert.deepEqual(readColours(null), OURS);
  assert.deepEqual(readColours("nonsense"), OURS);
  assert.deepEqual(readColours('{"up":"#123456","down":"red","long":5}'), { ...OURS, up: "#123456" });
});
