import assert from "node:assert/strict";
import { test } from "node:test";
import * as f from "../src/shared/formulas.ts";

const near = (a: number | null, b: number) => assert.ok(a !== null && Math.abs(a - b) < 1e-9, `${a} is not ${b}`);

test("positions become ratings from 1 to 99", () => {
  assert.deepEqual([0, 1, 1.5, 2].map((p) => f.ratingAt(p, 3)), [1, 50, 75, 99]);
});

test("a place is how many are smaller, and the rating starts at 1 and stops at 99", () => {
  assert.deepEqual([0, 1, 2, 9].map((x) => f.countBelow([1, 2, 2, 5], x)), [0, 0, 1, 4]);
  assert.deepEqual([0, 1, 50, 99, 100].map((below) => f.ratingAmong(below, 100)), [1, 1, 50, 99, 99]);
});

test("a yearly rate compounds, and nothing left is all of it lost", () => {
  near(f.yearlyRate(1, 8, 3), 1);
  assert.equal(f.yearlyRate(1, -2, 3), -1);
});

test("a score is the weighted mean of the places there are", () => {
  const places = { latest: 1, before: 0.5, earlier: 0, years3: 0.2, years5: 1, steady: 0.5 };
  near(f.placesScore(places, f.EARNINGS_WEIGHTS), (5 + 2 + 0 + 1 + 1 + 1) / 19);
  near(f.placesScore({ ...places, years3: null, years5: null }, f.EARNINGS_WEIGHTS), (5 + 2 + 0 + 1) / 13);
  near(f.placesScore({ ...places, years3: null, years5: null }, f.EARNINGS_WEIGHTS, { years3: 0.2 }), (5 + 2 + 0 + 1 + 1) / 18);
  assert.equal(f.placesScore({ a: null, b: null }, { a: 1, b: 2 }, { a: 0.5 }), null);
});

test("letters are even fifths", () => {
  assert.deepEqual(Array.from({ length: 10 }, (_, below) => f.fifth(below, 10)).join(""), "EEDDCCBBAA");
});

test("earnings on a straight line are perfectly steady, and too few or only losses say nothing", () => {
  near(f.unsteadinessOf([1, 2, 3, 4, 5]), 0);
  assert.ok(f.unsteadinessOf([1, 5, 1, 5, 1])! > f.unsteadinessOf([3, 3.1, 3, 3.1, 3])!);
  assert.equal(f.unsteadinessOf([1, 2, 3, 4]), null);
  assert.equal(f.unsteadinessOf([-1, -2, -1, -2, -1]), null);
});

test("a group's score goes by size, but no member is more than a quarter of it", () => {
  assert.equal(f.groupScore([{ score: 1, size: 3 }, { score: 0, size: 3 }, { score: 0, size: 3 }, { score: 0, size: 3 }]), 0.25);
  const giant = [{ score: 1, size: 1e12 }, ...Array.from({ length: 9 }, () => ({ score: 0, size: 1e9 }))];
  assert.ok(Math.abs(f.groupScore(giant) - 0.25) < 1e-5);
  // One of unknown size counts as a middling one.
  assert.equal(f.groupScore([{ score: 1, size: null }, ...[2, 2, 2].map((size) => ({ score: 0, size }))]), 0.25);
});

test("pressure weighs each day by its volume and by how new it is", () => {
  const day = (close: number, volume = 100, before = 10) => ({ high: 11, low: 9, close, volume, before });
  near(f.pressureScore([day(11)]), 1 + 5 * 0.08);
  near(f.pressureScore([day(9)]), -1 - 5 * 0.08);
  near(f.pressureScore([day(10.5)]), 0.5 + 5 * 0.05);
  // The newer of two equal and opposite days counts twice, and volume counts as it is.
  near(f.pressureScore([day(9), day(11)]), 1.4 / 3);
  near(f.pressureScore([day(9, 400), day(11, 100)]), (-1.4 * 4 + 1.4 * 2) / 6);
  // A gap up belongs to the day's range: closing at its low is still halfway from the close before.
  near(f.pressureScore([{ high: 14, low: 12, close: 12, volume: 1, before: 10 }]), 0 + 5 * 0.08);
  assert.equal(f.pressureScore([day(10, 0)]), null);
});

test("pressure letters start where the reference's do", () => {
  const starts = [0.52, 0.32, 0.27, 0.21, 0.15, 0.11, 0.09, 0.03, 0, -0.02, -0.09, -0.13];
  const letters = ["A+", "A", "A-", "B+", "B", "B-", "C+", "C", "C-", "D+", "D", "D-", "E"];
  assert.deepEqual(starts.map(f.pressureLetter), letters.slice(0, -1));
  assert.deepEqual(starts.map((x) => f.pressureLetter(x - 0.001)), letters.slice(1));
});

test("the combined score adds up its parts, each from 0 to 1", () => {
  const best = { strength: 99, earnings: 99, buying: "A+", quality: "A", industry: { rank: 1, of: 40 }, offHigh: 0 };
  near(f.combinedScore(best), 0.99 * 1.84 + 0.34 + 0.275 + 0.4);
  near(f.combinedScore({ strength: 50, earnings: 20, buying: "D-", quality: "D", industry: { rank: 40, of: 40 }, offHigh: -0.1 }),
    0.5 + 0.84 * 0.2 + 0.34 / 12 + 0.275 / 4 + 0.4 / 40 - 0.0145);
  near(f.combinedScore({ strength: 0, earnings: 0, buying: "E", quality: "E", industry: null, offHigh: 0 }), 0.2);
  near(f.combinedScore({ strength: 0, earnings: 0, buying: null, quality: null, industry: null, offHigh: 0 }), (0.34 + 0.275 + 0.4) / 2);
});
