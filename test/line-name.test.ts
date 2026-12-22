import assert from "node:assert/strict";
import { test } from "node:test";
import { overLine } from "../src/web/line-name.ts";

const bars = (top: number) => [{ left: 480, right: 520, top, bottom: top + 50 }];

test("the name stands clear of the highest point of its line", () => {
  assert.equal(overLine([60, 52, 58], 480, 520, bars(120)), 48);
});

test("where something is in the way it isn't written", () => {
  assert.equal(overLine([], 480, 520, []), null, "no line there");
  assert.equal(overLine([12, 15], 480, 520, []), null, "it would leave the chart at the top");
  assert.equal(overLine([60], 480, 520, bars(30)), null, "a bar or its price");
  assert.equal(overLine([60], 480, 520, [{ left: 0, right: 485, top: 0, bottom: 200 }]), null, "the block's edge");
  assert.equal(overLine([60], 480, 520, [{ left: 0, right: 470, top: 0, bottom: 200 }]), 56);
});
