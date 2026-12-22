import assert from "node:assert/strict";
import { test } from "node:test";
import { gradeScores, rankMetrics, scoresByPlace } from "../src/shared/ratings.ts";

const keys = ["x", "y", "z"] as const;
const a = { symbol: "A", x: 2, y: 0.5, z: 0 };
const b = { symbol: "B", x: 1, y: 2, z: 0 };
const c = { symbol: "C", x: 0.5, y: 1, z: null };

test("ranks each measure by itself, with ties in the middle of their places", () => {
  const ranks = rankMetrics([b, c, a], keys);
  assert.deepEqual(ranks.get("A"), { x: 99, y: 1, z: 50 });
  assert.deepEqual(ranks.get("B"), { x: 50, y: 99, z: 50 });
  assert.deepEqual(ranks.get("C"), { x: 1, y: 50, z: null });
  const d = { ...a, symbol: "D" };
  assert.equal(rankMetrics([a, b, d], keys).get("A")?.x, 75);
  assert.deepEqual(rankMetrics([a, b, d], keys), rankMetrics([d, b, a], keys));
});

test("invalid observations and singletons stay unrated", () => {
  const ranks = rankMetrics([a, { ...b, x: NaN, y: null, z: NaN }, { ...c, x: null, y: Infinity, z: -Infinity }], keys);
  for (const { x, y, z } of ranks.values()) assert.deepEqual([x, y, z], [null, null, null]);
});

test("rejects double counting", () => {
  assert.throws(() => rankMetrics([a, a], keys), /Duplicate/);
});

test("places run from 0 to 1 on each figure, among those that have it", () => {
  const rows = new Map([
    ["LOW", { x: -9, y: 5 }], ["MIDDLE", { x: 0, y: null }], ["HIGH", { x: 1e9, y: 6 }], ["NONE", { x: null, y: NaN }],
  ]);
  assert.deepEqual([...scoresByPlace(rows, { x: 3, y: 1 })], [["LOW", 0], ["MIDDLE", 0.5], ["HIGH", 1]]);
});

test("scores are graded by how many are below, and one alone isn't", () => {
  const share = (below: number, count: number) => below / count;
  assert.deepEqual([...gradeScores(new Map([["A", 7], ["B", 1], ["C", 7], ["D", 9]]), share).values()], [0.25, 0, 0.25, 0.75]);
  assert.equal(gradeScores(new Map([["A", 7]]), share).size, 0);
});
