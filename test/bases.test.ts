import assert from "node:assert/strict";
import { test } from "node:test";
import { findBases } from "../src/shared/bases.ts";
import { closedAt } from "../src/shared/calendar.ts";
import type { Bar } from "../src/shared/types.ts";

/** Made-up daily bars walking in straight lines through `points`: [days to get there, price]. */
function path(from: number, ...points: [number, number][]): Bar[] {
  const closes = [from];
  for (const [days, to] of points) {
    const at = closes.at(-1)!;
    for (let i = 1; i <= days; i++) closes.push(at + ((to - at) * i) / days);
  }
  return closes.map((close, i) => ({
    time: new Date(Date.UTC(2020, 0, 1 + i)).toISOString().slice(0, 10),
    open: close, high: close + 0.2, low: close - 0.2, close, volume: 1000,
  }));
}

/** An advance from 60 to 100, which every base here follows. */
const up: [number, number] = [100, 100];
const types = (bars: Bar[]) => findBases(bars).map((b) => [b.type, b.status]);

test("a flat base, broken out of on heavy volume", () => {
  const bars = path(60, up, [10, 92], [10, 97], [10, 93], [8, 99], [1, 102]);
  bars.at(-1)!.volume = 2000;
  const [base, ...rest] = findBases(bars);
  assert.equal(rest.length, 0);
  assert.deepEqual([base!.type, base!.status, base!.pivot, base!.stage, base!.volumeRatio], ["flat base", "broken out", 100.3, 1, 2]);
  assert.equal(base!.start, bars[100]!.time);
  assert.equal(base!.end, bars.at(-1)!.time);
  assert.ok(Math.abs(base!.depth - 8.38) < 0.1);
});

test("a cup with a handle is bought above the handle", () => {
  const [base] = findBases(path(60, up, [20, 76], [10, 75], [20, 97], [8, 91], [4, 98.5]));
  assert.deepEqual([base!.type, base!.status, base!.pivot], ["cup with handle", "broken out", 97.3]);
});

test("a double bottom is bought above its middle", () => {
  const [base] = findBases(path(60, up, [15, 80], [12, 91], [15, 78], [20, 93]));
  assert.deepEqual([base!.type, base!.status, base!.pivot], ["double bottom", "broken out", 91.3]);
});

test("a cup without a handle is bought above the old high", () => {
  const [base] = findBases(path(60, up, [25, 75], [30, 101]));
  assert.deepEqual([base!.type, base!.pivot], ["cup", 100.3]);
});

test("no base without an advance before it, when too short, or too deep", () => {
  assert.deepEqual(types(path(95, [100, 100], [15, 92], [20, 99], [1, 102])), []);
  assert.deepEqual(types(path(60, up, [8, 93], [8, 99], [1, 102])), []);
  assert.deepEqual(types(path(60, up, [30, 45], [50, 99], [1, 102])), []);
});

test("a base still forming is listed last", () => {
  assert.deepEqual(types(path(60, up, [10, 92], [20, 96])), [["flat base", "forming"]]);
});

test("a breakout that falls 8% under the buy point has failed", () => {
  assert.equal(findBases(path(60, up, [10, 92], [28, 99], [1, 102], [10, 90]))[0]!.status, "failed");
});

test("stages count up and start again after an undercut", () => {
  const two = path(60, up, [15, 92], [20, 99], [1, 102], [20, 125], [15, 115], [20, 123], [3, 128]);
  assert.deepEqual(findBases(two).map((b) => b.stage), [1, 2]);
  const reset = path(60, up, [15, 92], [20, 99], [1, 102], [20, 85], [60, 140], [15, 130], [20, 138], [3, 143]);
  // The fall under the first base's low ends its advance; the cup that follows is a first stage again.
  assert.deepEqual(findBases(reset).map((b) => b.stage), [1, 1, 2]);
});

test("later days never change an earlier breakout", () => {
  const bars = path(60, up, [15, 92], [20, 99], [1, 102], [20, 125], [15, 115], [20, 123], [3, 128], [40, 80]);
  const facts = (b: Bar[]) => findBases(b).filter((x) => x.status !== "forming").map((x) => ({ ...x, status: "" }));
  const all = facts(bars);
  assert.ok(all.length >= 2);
  for (let n = 1; n <= bars.length; n++) {
    const day = bars[n - 1]!.time;
    assert.deepEqual(facts(bars.slice(0, n)), all.filter((b) => b.end <= day));
  }
});

test("a close over the old high but not over the buy point leaves the base standing", () => {
  // The high is 100.2 and the buy point 100.3.
  for (const close of [100.25, 100.3]) {
    const bars = path(60, up, [10, 92], [20, 99], [1, close], [1, 102]);
    assert.deepEqual(findBases(bars).map((b) => [b.type, b.status, b.end]), [["flat base", "broken out", bars.at(-1)!.time]]);
  }
});

test("a handle may dip under the cup's middle, and a day that only trades above it leaves it standing", () => {
  // Cup from 100 down to 80, so its middle is 90; the handle runs from 96 down to 88.
  const bars = path(60, up, [20, 80], [10, 80], [20, 96], [6, 88], [4, 94]);
  bars.push({ ...bars.at(-1)!, time: "2020-12-01", high: 97, close: 94 });
  bars.push({ ...bars.at(-1)!, time: "2020-12-02", high: 96.6, close: 96.5 });
  const [base] = findBases(bars);
  assert.deepEqual([base!.type, base!.status, base!.pivot], ["cup with handle", "broken out", 96.3]);
});

test("a breakout's volume that is light so far isn't told until three the next morning in New York, and a heavy one at once", () => {
  const bars = path(60, up, [15, 92], [20, 99], [1, 102]), last = bars.at(-1)!, average = bars.at(-2)!.volume;
  const ratioAt = (volume: number, hours: number) => findBases([...bars.slice(0, -1), { ...last, volume }], closedAt(last.time) + hours * 3_600_000).at(-1)!.volumeRatio;
  assert.deepEqual([ratioAt(average, 1), ratioAt(average, 10.9), ratioAt(average, 11.1), ratioAt(2 * average, 1)], [null, null, 1, 2]);
});
