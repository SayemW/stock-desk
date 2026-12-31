// What a file keeps of a number is the same on the page as the number itself.
import assert from "node:assert/strict";
import { test } from "node:test";
import { percentKept, plainKept } from "../src/shared/kept-digits.ts";
import { signed } from "../src/web/format.ts";

test("a percentage isn't rounded up twice, or down", () => {
  // To two decimals the first is 12.25, and that is written 12.3. The computer has 12.35 as a bit less, and writes 12.3 for it.
  const cases = [[12.2496, 12.24], [-12.2496, -12.24], [12.3549, 12.36], [12.3449, 12.34], [12.35, 12.35], [0.0496, 0.04], [-0.0496, -0.04], [100.4996, 100.49], [99.9471, 99.94], [99.997, 99.99], [7.123456, 7.12], [0, 0]];
  assert.deepEqual(cases.map(([value]) => percentKept(value!)), cases.map(([, kept]) => kept));
});

test("whatever the number, the page shows the same, and it is off by less than one of the last digit kept", () => {
  for (let i = 0; i < 40_000; i++) {
    const value = (i % 2 ? -1 : 1) * i * 0.0137 * (1 + (i % 11) / 7), percent = percentKept(value), plain = plainKept(value);
    assert.equal(signed(percent), signed(value), String(value));
    assert.equal(percent.toFixed(1), value.toFixed(1), String(value));
    assert.equal(plain.toFixed(2), value.toFixed(2), String(value));
    assert.ok(Math.abs(percent - value) < 0.01 && Math.abs(plain - value) < 0.001, String(value));
  }
});
