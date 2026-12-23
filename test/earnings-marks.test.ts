import assert from "node:assert/strict";
import { test } from "node:test";
import { makeEarningsMarks } from "../src/web/earnings-marks.ts";
import { fakeChart } from "./fake-chart.ts";

test("announcements panned out of view are not drawn and hide nothing", () => {
  const { chart, series, texts, dots, draw } = fakeChart({ left: -12, seen: 265, right: 312 }, 50);
  makeEarningsMarks(chart, series, "blue", "white").show(["left", "seen", "right"].map((time) => ({ time, text: time, end: time })));
  draw();
  assert.deepEqual(dots, [265]);
  assert.deepEqual(texts.map((t) => [t.text, t.x]), [["seen", 209]]);
});
