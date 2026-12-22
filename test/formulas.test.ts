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

test("a group's letter goes by its rank as a share of all groups", () => {
  assert.deepEqual([1, 7, 8, 21, 28, 34, 48, 55, 61, 68, 71, 74, 81, 85, 86, 100].map((rank) => f.groupLetter(rank, 100)),
    ["A+", "A+", "A", "A", "A-", "B+", "B", "B-", "C+", "C", "C-", "D+", "D", "D-", "E", "E"]);
});

const WAVES = Array.from({ length: 400 }, (_, i) => {
  const before = 50 + 9 * Math.sin((i - 1) / 17) + (i % 5), close = 50 + 9 * Math.sin(i / 17) + ((i + 1) % 5);
  return { before, close, high: Math.max(before, close) + (i % 3), low: Math.min(before, close) - (i % 4), volume: i % 41 ? 1000 + 300 * (i % 7) : 90_000 };
});

test("pressure is the line's distance from its own mean of the year, by the formula written out", () => {
  // Each average with all its weights, instead of from the one before.
  const fade = (values: number[], n: number) => values.map((_, at) => {
    const weights = values.slice(0, at + 1).map((_, i) => (1 - 2 / (n + 1)) ** (at - i));
    return weights.reduce((sum, w, i) => sum + w * values[i]!, 0) / weights.reduce((sum, w) => sum + w, 0);
  });
  const moves = WAVES.map(({ high: h, low: l, close: c, before: p }) => (c - p + 0.7 * (2 * c - h - l)) / p);
  const usual = fade(moves.map(Math.abs), 42), traded = fade(WAVES.map((d) => d.volume), 20);
  const days = moves.map((d, i) => Math.max(-5, Math.min(5, d / usual[i]!)) * Math.min(6, WAVES[i]!.volume / traded[i]!) ** (1 / 3));
  const year = fade(fade(days, 42), 2).slice(-260), mean = year.reduce((a, b) => a + b) / 260;
  near(f.pressureScore(WAVES)!, (year.at(-1)! - mean) / Math.sqrt(year.reduce((sum, x) => sum + (x - mean) ** 2, 0) / 260));
});

test("pressure doesn't depend on the price's or the volume's size, and turns round with the days", () => {
  const score = f.pressureScore(WAVES)!;
  near(f.pressureScore(WAVES.map((d) => ({ before: d.before * 3, close: d.close * 3, high: d.high * 3, low: d.low * 3, volume: d.volume * 7 })))!, score);
  const up = { before: 10, close: 10.5, high: 10.5, low: 10, volume: 100 }, down = { before: 10, close: 9.5, high: 10, low: 9.5, volume: 100 };
  const turned = (first: typeof up, then: typeof up) => f.pressureScore(Array.from({ length: 300 }, (_, i) => (i < 270 ? first : then)))!;
  assert.ok(turned(down, up) > 1.35);
  near(turned(up, down), -turned(down, up));
});

test("there is no pressure in the first ten days, without volume, or where nothing moves", () => {
  assert.equal(f.pressureScore(WAVES.slice(0, 10)), null);
  assert.equal(f.pressureScore(WAVES.map((d) => ({ ...d, volume: 0 }))), null);
  assert.equal(f.pressureScore(WAVES.map((d) => ({ ...d, before: 10, close: 10, high: 10, low: 10 }))), null);
  for (const way of [1.01, 1.001, 0.99]) {
    const alike = Array.from({ length: 500 }, (_, i) => ({ before: way ** i, close: way ** (i + 1), high: Math.max(way ** i, way ** (i + 1)), low: Math.min(way ** i, way ** (i + 1)), volume: 100 }));
    assert.equal(f.pressureScore(alike), null);
  }
});

test("pressure letters start at their scores, and a young stock gets C at most", () => {
  const starts = [1.35, 0.9, 0.75, 0.6, 0.4, 0.25, 0.15, 0, -0.1, -0.2, -0.55, -0.7];
  const letters = ["A+", "A", "A-", "B+", "B", "B-", "C+", "C", "C-", "D+", "D", "D-", "E"];
  assert.deepEqual(starts.map((x) => f.pressureLetter(x)), letters.slice(0, -1));
  assert.deepEqual(starts.map((x) => f.pressureLetter(x - 0.001)), letters.slice(1));
  assert.deepEqual([f.pressureLetter(2, 360), f.pressureLetter(2, 361), f.pressureLetter(-0.6, 100)], ["C", "A+", "D-"]);
});

test("the combined score adds up its parts, each from 0 to 1", () => {
  const best = { strength: 99, earnings: 99, buying: "A+", quality: "A", industry: { rank: 1, of: 40 }, offHigh: 0 };
  near(f.combinedScore(best), 0.99 * 1.84 + 0.34 + 0.275 + 0.4);
  near(f.combinedScore({ strength: 50, earnings: 20, buying: "D-", quality: "D", industry: { rank: 40, of: 40 }, offHigh: -0.1 }),
    0.5 + 0.84 * 0.2 + 0.34 / 12 + 0.275 / 4 + 0.4 / 40 - 0.0145);
  near(f.combinedScore({ strength: 0, earnings: 0, buying: "E", quality: "E", industry: null, offHigh: 0 }), 0.2);
  near(f.combinedScore({ strength: 0, earnings: 0, buying: null, quality: null, industry: null, offHigh: 0 }), (0.34 + 0.275 + 0.4) / 2);
});
