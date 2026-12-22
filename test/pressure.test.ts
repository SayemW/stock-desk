import test from "node:test";
import assert from "node:assert/strict";
import { SESSIONS, volumePressure } from "../src/shared/pressure.ts";

const flat = () => Array.from({ length: SESSIONS + 1 }, () => ({ high: 11, low: 9, close: 10, volume: 100 }));

test("closes at the top of rising days are buying, at the bottom of falling days selling", () => {
  const rising = flat().map((b, i) => ({ ...b, close: 10 * 1.01 ** i, high: 10 * 1.01 ** i, low: 9 * 1.01 ** i }));
  assert.equal(volumePressure(rising)!.grade, "A");
  const falling = flat().map((b, i) => ({ ...b, close: 10 * 0.99 ** i, low: 10 * 0.99 ** i, high: 11 * 0.99 ** i }));
  assert.equal(volumePressure(falling)!.grade, "E");
  assert.deepEqual(volumePressure(flat()), { grade: "C", percent: 0 });
});

test("one huge day counts as three average days at most", () => {
  const huge = (volume: number) => volumePressure(flat().with(-1, { high: 20, low: 10, close: 20, volume }))!.percent;
  // The last day scores 1 and the rest 0, so the score is its share of the weight.
  assert.ok(huge(1e9) < 100);
  assert.ok(huge(1000) <= 100 * 3 * (7400 / SESSIONS) / (6400 + 3 * (7400 / SESSIONS)) + 1e-9);
  assert.ok(huge(1000) < 6);
});

test("needs enough valid bars and some volume", () => {
  assert.equal(volumePressure(flat().slice(1)), null);
  assert.equal(volumePressure(flat().map((b) => ({ ...b, volume: 0 }))), null);
  for (const volume of [-1, NaN, Infinity]) assert.equal(volumePressure(flat().with(-1, { high: 11, low: 9, close: 10, volume })), null);
  assert.equal(volumePressure(flat().with(0, { high: 11, low: 9, close: 0, volume: 1 })), null);
});
