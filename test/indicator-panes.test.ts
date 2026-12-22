import assert from "node:assert/strict";
import { test } from "node:test";
import type { IChartApi } from "lightweight-charts";
import { added, type Indicator } from "../src/shared/indicators.ts";
import { makeIndicators, overZero } from "../src/web/indicators.ts";

/** Panes as lists of series, starting with prices, volume and the figures. */
function fakeChart() {
  const panes: object[][] = [[{ is: "prices" }], [{ is: "volume" }], [{ is: "figures" }]];
  const addSeries = (_: unknown, options: { color: string }, place: number) => {
    const series = {
      is: options.color, data: [] as object[],
      setData: (data: object[]) => (series.data = data),
      applyOptions() {}, createPriceLine() {},
      priceScale: () => ({ applyOptions() {} }),
      getPane: () => ({ setStretchFactor() {} }),
    };
    (panes[place] ??= []).push(series);
    return series;
  };
  const chart = {
    addSeries,
    panes: () => panes,
    swapPanes: (a: number, b: number) => ([panes[a], panes[b]] = [panes[b]!, panes[a]!]),
    removeSeries(series: object) {
      const at = panes.findIndex((pane) => pane.includes(series));
      panes[at] = panes[at]!.filter((s) => s !== series);
      if (!panes[at].length) panes.splice(at, 1);
    },
  };
  return { chart: chart as unknown as IChartApi, panes, order: () => panes.map((pane) => (pane[0] as { is: string }).is) };
}
const RSI = "#e8590c", MACD_COLUMNS = "#b9bbc2", ATR = "#008a17";
const bars = Array.from({ length: 60 }, (_, i) => ({ high: i + 2, low: i, close: i + 1 }));
const times = bars.map((_, i) => String(i));

test("panes come in the order chosen, over the figures, and go with their indicator", () => {
  const { chart, order, panes } = fakeChart();
  const indicators = makeIndicators(chart, { text: "" });
  let chosen: Indicator[] = [];
  for (const kind of ["rsi", "macd", "atr", "bands"] as const) chosen = added(chosen, kind);
  // All at once, as after a reload.
  indicators.show(bars, times, 0, chosen);
  assert.deepEqual(order(), ["prices", "volume", RSI, MACD_COLUMNS, ATR, "figures"]);
  assert.equal(panes[0]!.length, 4);
  indicators.show(bars, times, 0, chosen.filter((i) => i.kind !== "macd"));
  assert.deepEqual(order(), ["prices", "volume", RSI, ATR, "figures"]);
  indicators.show(bars, times, 0, []);
  assert.deepEqual([order(), panes[0]!.length], [["prices", "volume", "figures"], 1]);
});

test("values are worked out from all bars, and only those of the bars shown are drawn", () => {
  const { chart, panes } = fakeChart();
  makeIndicators(chart, { text: "" }).show(bars, times, 50, [{ kind: "sma", values: [20], color: 0 }]);
  const { data } = panes[0]![1] as { data: object[] };
  assert.deepEqual([data.length, data[0]], [10, { time: "50", value: 41.5 }]);
});

test("a line that falls under zero doesn't set the prices' scale", () => {
  const range = (minValue: number) => ({ priceRange: { minValue, maxValue: 500 } });
  assert.deepEqual(overZero(() => range(3)), range(3));
  assert.deepEqual([overZero(() => range(-40)), overZero(() => range(0)), overZero(() => null)], [null, null, null]);
});
