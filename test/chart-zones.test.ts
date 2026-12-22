import assert from "node:assert/strict";
import { test } from "node:test";
import { zonesOf } from "../src/web/bases.ts";
import { axisFormat, price } from "../src/web/format.ts";

test("a forming base has a zone to buy in, and one broken out also where to sell", () => {
  const colors = { base: "b", up: "u", down: "d" }, base = { pivot: 100, end: "2026-12-01" };
  assert.deepEqual(zonesOf({ ...base, status: "forming" }, colors), [{ from: base.end, low: 100, high: 105, color: "b" }]);
  assert.deepEqual(zonesOf({ ...base, status: "broken out" }, colors).slice(1), [
    { from: base.end, low: 120, color: "u" },
    { from: base.end, high: 92, color: "d" },
  ]);
});

test("prices are written the same on the axis as elsewhere", () => {
  assert.deepEqual([0.3917, 7308.44, 873160.94, -12000].map(price), ["0.3917", "7308.44", "873,160.94", "-12,000.00"]);
  assert.equal(axisFormat(0.39).minMove, 0.0001);
  assert.equal(axisFormat(12).formatter(12.5), "12.50");
});
