import assert from "node:assert/strict";
import { test } from "node:test";
import { makePriceMarks } from "../src/web/price-marks.ts";
import { fakeChart } from "./fake-chart.ts";

test("labels by an edge are moved inside it, and bars out of view have none", () => {
  const { chart, series, texts, draw } = fakeChart({ gone: -5, left: 3, right: 298 }, 40);
  makePriceMarks(chart, series, "gray")
    .show(["gone", "left", "right"].map((time) => ({ time, price: 50, text: time, above: false })));
  draw();
  assert.deepEqual(texts.map((t) => [t.text, t.x]), [["right", 278], ["left", 22]]);
});

test("a label that a level line would cross goes past it", () => {
  const { chart, series, texts, draw } = fakeChart({ a: 100, b: 200, c: 250 }, 40);
  makePriceMarks(chart, series, "gray").show(
    [{ time: "a", price: 100, text: "high", above: true }, { time: "c", price: 100, text: "beside", above: true }],
    // Two lines close together over the first bar; neither reaches the second.
    [{ price: 93, from: "a", to: "b" }, { price: 82, from: "a", to: "b" }],
  );
  draw();
  assert.deepEqual(texts.map((t) => [t.text, t.y]), [["beside", 92], ["high", 74]]);
});

test("a price keeps off a marker's text, on its own bar or the next one, and only on its side", () => {
  const { chart, series, texts, draw } = fakeChart({ own: 100, beside: 115, far: 260 }, 40);
  const at = (time: string, above = true, text = time) => ({ time, price: 100, text, above });
  const split = at("own", true, "10:1");
  makePriceMarks(chart, series, "gray").show([at("beside")], [], [split]);
  draw();
  makePriceMarks(chart, series, "gray").show([at("own"), at("far"), at("beside", false)], [], [split]);
  draw();
  const y = Object.fromEntries(texts.map((t) => [t.text, t.y]));
  assert.equal(y.own, 74);
  assert.equal(y.far, 92);
  assert.equal(y.beside, 108);
  assert.equal(texts.find((t) => t.text === "beside")?.y, 74);
});
