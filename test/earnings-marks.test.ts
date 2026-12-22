import assert from "node:assert/strict";
import { test } from "node:test";
import { makeEarningsMarks } from "../src/web/earnings-marks.ts";

test("announcements panned out of view are not drawn and hide nothing", () => {
  const at: Record<string, number> = { left: -12, seen: 265, right: 312 };
  const dots: number[] = [], labels: [string, number][] = [];
  let primitive: any;
  const chart = { timeScale: () => ({ timeToCoordinate: (time: string) => at[time] }) };
  const series = { attachPrimitive: (p: unknown) => (primitive = p) };
  const context = {
    measureText: () => ({ width: 50 }),
    fillText: (text: string, x: number) => labels.push([text, x]),
    arc: (x: number) => dots.push(x),
    fillRect() {}, beginPath() {}, fill() {},
  };

  makeEarningsMarks(chart as any, series as any, "blue", "white")
    .show(["left", "seen", "right"].map((time) => ({ time, text: time })));
  primitive.paneViews()[0].renderer().draw({
    useMediaCoordinateSpace: (draw: (scope: unknown) => void) => draw({ context, mediaSize: { width: 300, height: 200 } }),
  });

  assert.deepEqual(dots, [265]);
  assert.deepEqual(labels, [["seen", 209]]);
});
