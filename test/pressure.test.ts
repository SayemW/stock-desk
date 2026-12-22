import test from "node:test";
import assert from "node:assert/strict";
import { volumePressure } from "../src/shared/pressure.ts";

function sample(up: number, down: number) {
  const bars = Array.from({ length: 51 }, () => ({ close: 10, volume: 0 }));
  bars[1] = { close: 11, volume: up };
  bars[2].volume = down;
  bars[50].volume = 100 - up - down;
  return bars;
}

test("grade boundaries include unchanged volume in the denominator", () => {
  for (const [percent, grade] of [[20, "A"], [5, "B"], [4, "C"], [0, "C"], [-4, "C"], [-5, "D"], [-20, "E"]] as const) {
    assert.deepEqual(volumePressure(sample(30 + percent, 30)), { grade, percent });
  }
});

test("uses only the latest 50 changes and requires valid volume and closes", () => {
  const bars = sample(50, 30);
  assert.equal(volumePressure(bars.slice(1)), null);
  assert.equal(volumePressure([...bars, { close: 10, volume: 0 }])?.grade, "E");
  assert.equal(volumePressure(bars.map(b => ({ ...b, volume: 0 }))), null);
  for (const volume of [-1, NaN, Infinity]) {
    assert.equal(volumePressure(bars.with(-1, { close: 10, volume })), null);
  }
  assert.equal(volumePressure(bars.with(0, { close: 0, volume: 0 })), null);
});
