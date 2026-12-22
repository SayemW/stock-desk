import assert from "node:assert/strict";
import { test } from "node:test";
import { axisFormat, direction, price, signed } from "../src/web/format.ts";

test("prices are written the same on the axis as elsewhere", () => {
  assert.deepEqual([0.3917, 7308.44, 873160.94, -12000].map(price), ["0.3917", "7308.44", "873,160.94", "-12,000.00"]);
  assert.equal(axisFormat(0.39).minMove, 0.0001);
  assert.equal(axisFormat(12).formatter(12.5), "12.50");
});

test("changes that round to zero have neither a sign nor a direction", () => {
  for (const value of [-0.049, -0, 0, 0.049]) {
    assert.equal(signed(value), "0.0%");
    assert.equal(direction(value), "");
  }
  assert.deepEqual([-0.05, 0.05, null].map(signed), ["-0.1%", "+0.1%", "—"]);
  assert.deepEqual([-0.05, 0.05, null].map(direction), ["down", "up", ""]);
});
