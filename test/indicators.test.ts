import assert from "node:assert/strict";
import { test } from "node:test";
import { added, atr, bands, canAdd, ema, fitting, labelOf, linesOf, macd, readIndicators, rsi, type Indicator } from "../src/shared/indicators.ts";

const rounded = (values: (number | null)[], digits = 2) => values.map((v) => v && Number(v.toFixed(digits)));

test("an exponential average starts at the plain mean and moves by 2 / (length + 1)", () => {
  assert.deepEqual(ema([1, 2, 3, 7, 5], 3), [null, null, 2, 4.5, 4.75]);
  assert.deepEqual(ema([null, 1, 2, 3], 2), [null, null, 1.5, 2.5]);
});

test("RSI, worked out by hand over three bars", () => {
  // Moves +1, -1, +3: rises (1+0+3)/3, falls 1/3. Then -2: rises 4/3*2/3, falls (1/3*2+2)/3.
  assert.deepEqual(rounded(rsi([10, 11, 10, 13, 11], 3)), [null, null, null, 80, 50]);
  assert.deepEqual(rsi([1, 2, 3], 2).at(-1), 100);
  assert.deepEqual(rsi([3, 2, 1], 2).at(-1), 0);
  assert.deepEqual(rsi([5, 5, 5], 2).at(-1), 50);
});

test("true range counts the gap from the close before", () => {
  const bars = [{ high: 10, low: 9, close: 9 }, { high: 12, low: 11, close: 11 }, { high: 11, low: 8, close: 10 }, { high: 10, low: 10, close: 10 }];
  assert.deepEqual(atr(bars, 2), [null, null, 3, 1.5]);
});

test("bands lie as far from the average as the closes vary", () => {
  const { over, middle, under } = bands([2, 4, 4, 4, 5, 5, 7, 9], 8, 2);
  assert.deepEqual([over.at(-1), middle.at(-1), under.at(-1), over[6]], [9, 5, 1, null]);
});

test("MACD is the fast average less the slow, whichever is given first", () => {
  const closes = Array.from({ length: 60 }, (_, i) => 100 + i);
  const { line, signal, difference } = macd(closes, 12, 26, 9);
  // On a straight line an average trails by (length - 1) / 2 bars.
  assert.deepEqual(rounded([line[24]!, line[25]!, line.at(-1)!, signal[32]!, signal[33]!, difference.at(-1)!]), [null, 7, 7, null, 7, 0]);
  assert.deepEqual(macd(closes, 26, 12, 9), { line, signal, difference });
});

test("as many as fit are chosen, each in a colour of its own", () => {
  let chosen: Indicator[] = [];
  for (const kind of ["rsi", "macd", "atr", "rsi", "ema"] as const) chosen = added(chosen, kind);
  assert.deepEqual(chosen.map(labelOf), ["RSI 14", "MACD 12/26/9", "ATR 14", "EMA 21"]);
  assert.equal(canAdd(chosen, "rsi"), false);
  chosen = added(added(added(chosen.slice(1), "bands"), "sma"), "sma");
  assert.deepEqual(chosen.map((i) => i.color), [1, 2, 3, 0, 4, 5]);
  assert.equal(canAdd(chosen, "sma"), false);
});

test("what was kept comes back, and what isn't right is left out", () => {
  const chosen = added(added([], "bands"), "macd");
  assert.deepEqual(readIndicators(JSON.stringify(chosen)), chosen);
  const odd = [null, { kind: "x", values: [1] }, { kind: "rsi" }, { kind: "rsi", values: ["9"] }, { kind: "ema", values: [9999] }];
  assert.deepEqual(readIndicators(JSON.stringify(odd)).map(labelOf), ["EMA 400"]);
  for (const text of [null, "", "{", "3", "{}"]) assert.deepEqual(readIndicators(text), []);
  assert.deepEqual([fitting("sma", 0, 0), fitting("bands", 1, 2.3), fitting("sma", 0, NaN), fitting("sma", 1, 5)], [2, 2.5, null, null]);
});

test("every kind draws a value for the latest bar", () => {
  const bars = Array.from({ length: 80 }, (_, i) => ({ high: 12 + i % 7, low: 9 + i % 5, close: 10 + i % 6 }));
  for (const kind of ["sma", "ema", "bands", "rsi", "macd", "atr"] as const) {
    for (const { values } of linesOf(added([], kind)[0]!, bars)) assert.ok(values.length === 80 && Number.isFinite(values.at(-1)), kind);
  }
});
