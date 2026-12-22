import assert from "node:assert/strict";
import { test } from "node:test";
import { axisFormat, price } from "../src/web/format.ts";

test("prices are written the same on the axis as elsewhere", () => {
  assert.deepEqual([0.3917, 7308.44, 873160.94, -12000].map(price), ["0.3917", "7308.44", "873,160.94", "-12,000.00"]);
  assert.equal(axisFormat(0.39).minMove, 0.0001);
  assert.equal(axisFormat(12).formatter(12.5), "12.50");
});
