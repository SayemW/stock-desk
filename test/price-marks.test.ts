import assert from "node:assert/strict";
import { test } from "node:test";
import { makePriceMarks } from "../src/web/price-marks.ts";
import { fakeChart } from "./fake-chart.ts";

test("labels by an edge are moved inside it, and bars out of view have none", () => {
  const { chart, series, texts, draw } = fakeChart({ gone: -5, left: 3, right: 298 }, 40);
  makePriceMarks(chart, series, "gray")
    .show(["gone", "left", "right"].map((time) => ({ time, price: 50, text: time, above: false, clear: false })));
  draw();
  assert.deepEqual(texts.map((t) => [t.text, t.x]), [["right", 278], ["left", 22]]);
});

test("a label that a level line would cross goes past it", () => {
  const { chart, series, texts, draw } = fakeChart({ a: 100, b: 200, c: 250 }, 40);
  makePriceMarks(chart, series, "gray").show(
    [{ time: "a", price: 100, text: "high", above: true, clear: false }, { time: "c", price: 100, text: "beside", above: true, clear: false }],
    // Two lines close together over the first bar; neither reaches the second.
    [{ price: 93, from: "a", to: "b" }, { price: 82, from: "a", to: "b" }],
  );
  draw();
  assert.deepEqual(texts.map((t) => [t.text, t.y]), [["beside", 92], ["high", 74]]);
});
