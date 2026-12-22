import assert from "node:assert/strict";
import { test } from "node:test";
import { makePriceMarks } from "../src/web/price-marks.ts";

test("labels by an edge are moved inside it, and bars out of view have none", () => {
  const at: Record<string, number> = { gone: -5, left: 3, right: 298 };
  const written: [string, number][] = [];
  let primitive: any;
  const chart = { timeScale: () => ({ timeToCoordinate: (time: string) => at[time] }) };
  const series = { attachPrimitive: (p: unknown) => (primitive = p), priceToCoordinate: () => 50 };
  const context = { measureText: () => ({ width: 40 }), fillText: (text: string, x: number) => written.push([text, x]) };

  makePriceMarks(chart as any, series as any, "gray")
    .show(["gone", "left", "right"].map((time) => ({ time, price: 1, text: time, above: false, clear: false })));
  primitive.paneViews()[0].renderer().draw({
    useMediaCoordinateSpace: (draw: (scope: unknown) => void) => draw({ context, mediaSize: { width: 300, height: 200 } }),
  });

  assert.deepEqual(written, [["right", 278], ["left", 22]]);
});
