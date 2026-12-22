import test from "node:test";
import assert from "node:assert/strict";
import { SESSIONS, volumePressure } from "../src/shared/pressure.ts";

/** Falls, then rises from day `turn` on, each day closing at the end of its range. */
const turning = (length: number, turn: number, way = 1) => {
  let close = 100;
  return Array.from({ length }, (_, i) => {
    const before = close;
    close *= 1 + (i < turn ? -way : way) * 0.01;
    return { high: Math.max(before, close), low: Math.min(before, close), close, volume: 100 };
  });
};

test("a turn to rising days is buying, one to falling days selling", () => {
  assert.equal(volumePressure(turning(500, 470))!.grade, "A+");
  assert.equal(volumePressure(turning(500, 470, -1))!.grade, "E");
});

test("a stock of 360 days or fewer gets C at most", () => {
  assert.equal(volumePressure(turning(361, 330))!.grade, "A+");
  assert.equal(volumePressure(turning(360, 330))!.grade, "C");
  assert.equal(volumePressure(turning(360, 330, -1))!.grade, "E");
});

test("a day with an impossible price is left out", () => {
  const bars = turning(500, 470);
  for (const wrong of [{ volume: -1 }, { volume: NaN }, { close: 0 }, { high: 1, low: 2 }]) {
    assert.deepEqual(volumePressure(bars.toSpliced(300, 0, { ...bars[300]!, ...wrong })), volumePressure(bars));
  }
});

test("needs enough days and some volume in the latest", () => {
  assert.equal(volumePressure(turning(SESSIONS, 20)), null);
  assert.ok(volumePressure(turning(SESSIONS + 1, 20)));
  assert.equal(volumePressure(turning(500, 470).map((b, i) => (i < 450 ? b : { ...b, volume: 0 }))), null);
});
