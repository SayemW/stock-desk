import assert from "node:assert/strict";
import { test } from "node:test";
import * as f from "../src/shared/formulas.ts";

const near = (a: number | null, b: number) => assert.ok(a !== null && Math.abs(a - b) < 1e-9, `${a} is not ${b}`);

test("positions become ratings from 1 to 99", () => {
  assert.deepEqual([0, 1, 1.5, 2].map((p) => f.ratingAt(p, 3)), [1, 50, 75, 99]);
});

test("strength is the close against its average, or a year's changes with the last quarter counting twice", () => {
  assert.equal(f.againstAverage((ago) => [12, 10, 8][ago] ?? null, 3), 1.2);
  assert.equal(f.againstAverage((ago) => [12, 10][ago] ?? null, 3), null);
  const prices: Record<number, number> = { 0: 100, 63: 50, 126: 200, 189: 25, 252: 400 };
  near(f.yearStrength((ago) => prices[ago] ?? null), (2 * 1 - 0.5 + 3 - 0.75) / 5);
  assert.equal(f.yearStrength((ago) => (ago === 189 ? null : 100)), null);
});

test("a yearly rate compounds, and nothing left is all of it lost", () => {
  near(f.yearlyRate(1, 8, 3), 1);
  assert.equal(f.yearlyRate(1, -2, 3), -1);
});

test("the earnings score weighs what there is, puts a missing long record low, and halves for a loss", () => {
  near(f.earningsScore({ latest: 1, before: 0.5, years: 0 }, false), 2.5 / 5);
  near(f.earningsScore({ latest: 1, before: null, years: null }, false), (2 + 2 / 3) / 4);
  near(f.earningsScore({ latest: 1, before: 1, years: 1 }, true), 0.5);
});

test("earnings on a straight line are perfectly steady, and too few or only losses say nothing", () => {
  near(f.unsteadinessOf([1, 2, 3, 4, 5]), 0);
  assert.ok(f.unsteadinessOf([1, 5, 1, 5, 1])! > f.unsteadinessOf([3, 3.1, 3, 3.1, 3])!);
  assert.equal(f.unsteadinessOf([1, 2, 3, 4]), null);
  assert.equal(f.unsteadinessOf([-1, -2, -1, -2, -1]), null);
});

test("the business score is the mean of the ratings there are", () => {
  assert.equal(f.businessScore([90, null, 30]), 60);
  assert.equal(f.businessScore([null, null, null]), null);
});

test("a group's score goes by size, but no member is more than a quarter of it", () => {
  assert.equal(f.groupScore([{ score: 1, size: 3 }, { score: 0, size: 3 }, { score: 0, size: 3 }, { score: 0, size: 3 }]), 0.25);
  const giant = [{ score: 1, size: 1e12 }, ...Array.from({ length: 9 }, () => ({ score: 0, size: 1e9 }))];
  assert.ok(Math.abs(f.groupScore(giant) - 0.25) < 1e-5);
  // One of unknown size counts as a middling one.
  assert.equal(f.groupScore([{ score: 1, size: null }, ...[2, 2, 2].map((size) => ({ score: 0, size }))]), 0.25);
});

test("pressure goes from -100 to 100 and its letters are even about 0", () => {
  const day = (close: number, move: number) => ({ high: 11, low: 9, close, volume: 100, move });
  assert.equal(f.pressureScore([day(11, 0.02), day(11, 0.02)]), 75);
  assert.equal(f.pressureScore([day(9, -0.02), day(9, -0.02)]), -75);
  assert.equal(f.pressureScore([{ ...day(10, 0), volume: 0 }]), null);
  assert.deepEqual([8, 7.9, 3, 2.9, -2.9, -3, -7.9, -8].map(f.pressureLetter), ["A", "B", "B", "C", "C", "D", "D", "E"]);
});

test("the combined score needs its first three parts, and stands low without the last", () => {
  const all = { strength: 90, earnings: 80, industry: 70, business: 60 };
  assert.equal(f.combinedScore(all), 2 * 90 + 2 * 80 + 70 + 60);
  assert.equal(f.combinedScore({ ...all, business: null }), 2 * 90 + 2 * 80 + 70 + 33);
  for (const part of ["strength", "earnings", "industry"]) assert.equal(f.combinedScore({ ...all, [part]: null }), null);
});
