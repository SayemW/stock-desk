import assert from "node:assert/strict";
import { test } from "node:test";
import type { IChartApi } from "lightweight-charts";
import { added } from "../src/shared/indicators.ts";
import { READY, type Indicator } from "../src/shared/lines.ts";
import { averageOf, loadOthers, makeIndicators, overZero } from "../src/web/indicators.ts";

/** Panes as lists of series, starting with prices, volume and the figures. */
function fakeChart() {
  const panes: object[][] = [[{ is: "prices" }], [{ is: "volume" }], [{ is: "figures" }]];
  const addSeries = (_: unknown, options: { color?: string }, place: number) => {
    const series = {
      is: options.color ?? "", width: 0, data: [] as object[],
      setData: (data: object[]) => (series.data = data),
      applyOptions({ color, lineWidth }: { color?: string; lineWidth?: number }) { if (color) [this.is, this.width] = [color, lineWidth!]; }, createPriceLine() {},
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
const COLOURS = { text: "", short: "#1d87cd", long: "#4c1698" };
const RSI = "#662200", MACD_COLUMNS = "#b9bbc2", ATR = "#4da6ff";
const bars = Array.from({ length: 60 }, (_, i) => ({ open: i, high: i + 2, low: i, close: i + 1 }));
const times = bars.map((_, i) => String(i));
const drawing = (from = 0) => ({ bars, times, from, timeframe: "D" as const, days: [] });

test("before the others are loaded their strips stand empty in their places, and are drawn once they've come", async () => {
  const { chart, order, panes } = fakeChart(), indicators = makeIndicators(chart, COLOURS), chosen = added(added(added([...READY], "rsi"), "bands"), "atr");
  // A plain average that is set to the opens has to wait as well, and one set back has not.
  const opens = READY.map((one) => ({ ...one, values: one.values.with(1, 1) }));
  for (const [lines, count] of [[READY, 3], [opens, 1], [READY, 3]] as const) {
    indicators.show(drawing(), lines);
    assert.equal(panes[0]!.length, count);
  }
  indicators.show(drawing(0), chosen);
  assert.deepEqual([order(), panes[0]!.length], [["prices", "volume", RSI, ATR, "figures"], 3]);
  assert.deepEqual(panes.slice(2, 4).map((pane) => (pane[0] as { data: object[] }).data.length), [0, 0]);
  assert.deepEqual([await loadOthers([...READY]), await loadOthers(chosen), await loadOthers(chosen)], [false, true, false]);
  indicators.show(drawing(0), chosen);
  assert.deepEqual([order(), panes[0]!.length], [["prices", "volume", RSI, ATR, "figures"], 6]);
  assert.ok(panes.slice(2, 4).every((pane) => (pane[0] as { data: object[] }).data.length > 40));
});

test("a line drawn already that a newer page sets to something unknown here goes, and comes back with a known one", async () => {
  await loadOthers(added([], "rsi"));
  for (const [kind, known, unknown] of [["ema", [21, 1, 0], [21, 9, 0]], ["macd", [12, 26, 9], [12, 26, 900]]] as const) {
    const { chart, panes } = fakeChart(), indicators = makeIndicators(chart, COLOURS), strip = kind === "macd" ? { strip: true as const } : {};
    const of = (values: readonly number[]): Indicator => ({ kind, values: [...values], color: 0, ...strip });
    const lines = () => panes.flat().filter((s) => (s as { data?: object[] }).data?.length).length;
    indicators.show(drawing(), [of(known)]);
    const before = lines();
    indicators.show(drawing(), [of(unknown)]);
    const gone = lines();
    indicators.show(drawing(), [of(known)]);
    assert.deepEqual([gone, lines()], [0, before], kind);
  }
});

test("strips chosen in another order stand as they would after a reload, and each line looks as chosen", () => {
  const { chart, order, panes } = fakeChart(), indicators = makeIndicators(chart, COLOURS), chosen = added(added([], "rsi"), "atr");
  indicators.show(drawing(0), chosen);
  const turned: Indicator[] = [chosen[1]!, { ...chosen[0]!, paint: "#123456", width: 3 }];
  indicators.show(drawing(0), turned);
  assert.deepEqual([order(), (panes[3]![0] as { width: number }).width], [["prices", "volume", "#8800cc", "#123456", "figures"], 3]);
});

test("an alert goes with a plain average of 50 or 200 days, and with no other line", () => {
  const of = (kind: Indicator["kind"], ...values: number[]) => averageOf({ kind, values, color: 0 });
  assert.deepEqual([averageOf(READY[0]!), averageOf(READY[1]!), of("sma", 50, 0, 0)], ["sma50", "sma200", "sma50"]);
  assert.deepEqual([of("sma", 60, 0, 1), of("sma", 50, 2, 1), of("ema", 50, 0, 1), averageOf(null)], [null, null, null, null]);
});

test("panes come in the order chosen, over the figures, and go with their indicator", () => {
  const { chart, order, panes } = fakeChart();
  const indicators = makeIndicators(chart, COLOURS);
  let chosen: Indicator[] = [];
  for (const kind of ["rsi", "macd", "atr", "bands"] as const) chosen = added(chosen, kind);
  // All at once, as after a reload.
  indicators.show(drawing(0), chosen);
  assert.deepEqual(order(), ["prices", "volume", RSI, MACD_COLUMNS, ATR, "figures"]);
  assert.equal(panes[0]!.length, 4);
  indicators.show(drawing(0), chosen.filter((i) => i.kind !== "macd"));
  assert.deepEqual(order(), ["prices", "volume", RSI, ATR, "figures"]);
  indicators.show(drawing(0), []);
  assert.deepEqual([order(), panes[0]!.length], [["prices", "volume", "figures"], 1]);
});

test("values are worked out from all bars, and only those of the bars shown are drawn", () => {
  const { chart, panes } = fakeChart();
  makeIndicators(chart, COLOURS).show(drawing(50), [{ kind: "sma", values: [20, 0, 1], color: 0 }]);
  const { data } = panes[0]![1] as { data: object[] };
  assert.deepEqual([data.length, data[0]], [10, { time: "50", value: 41.5 }]);
});

test("a line that falls under zero doesn't set the prices' scale", () => {
  const range = (minValue: number) => ({ priceRange: { minValue, maxValue: 500 } });
  assert.deepEqual(overZero(() => range(3)), range(3));
  assert.deepEqual([overZero(() => range(-40)), overZero(() => range(0)), overZero(() => null)], [null, null, null]);
});
