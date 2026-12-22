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
  assert.equal(f.placesScore({ a: null, b: null }, { a: 1, b: 2 }), null);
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
