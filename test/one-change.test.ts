// A stock's change today is the same wherever it stands: against the close before that Yahoo names today.
import assert from "node:assert/strict";
import { test } from "node:test";
import { withToday } from "../src/shared/live.ts";
import { aggregate, changeOf, percentChange } from "../src/shared/series.ts";
import type { Bar, History } from "../src/shared/types.ts";
import { barValues } from "../src/web/header.ts";
import { changes } from "../src/web/technical.ts";

const bar = (time: string, close: number): Bar => ({ time, open: close, high: close, low: close, close, volume: 1 });
const prices = (...days: [string, number][]): History => ({ symbol: "A", bars: days.map(([time, close]) => bar(time, close)), splits: [], firstTradeDate: null, fetchedAt: "" });

test("the change is against Yahoo's close before wherever it stands, also where a split isn't recognised", () => {
  const history = { ...prices(["2026-12-21", 2.44]), fetchedAt: "2026-12-21T22:30:00Z" };
  const { bars } = withToday(history, { bar: bar("2026-12-22", 3.46557), previousClose: 4.239175 })!;
  const [before, today] = bars as [Bar, Bar], row = -18.249;
  for (const change of [changeOf(today, before), barValues({ ...history, bars }).change]) assert.ok(Math.abs(Number(change) - row) < 0.001, String(change));
  assert.deepEqual(changes(bars)[0], ["Day", "-18.2%", "down"]);
  assert.equal(changeOf(before, undefined), null);
  // Without one of Yahoo's it's the bar before, and so it is for the days before today.
  assert.equal(changeOf(bar("2026-12-22", 3.66), before), percentChange(3.66, 2.44));
});

test("a week that began today goes by the same close before, and one that didn't by the week before", () => {
  const { bars } = withToday({ ...prices(["2026-12-17", 4], ["2026-12-18", 5]), fetchedAt: "2026-12-18T22:30:00Z" }, { bar: bar("2026-12-21", 6), previousClose: 5.01 })!;
  const weeks = aggregate(bars, "W");
  assert.equal(changeOf(weeks[1]!, weeks[0]), percentChange(6, 5.01));
  const later = aggregate(withToday({ ...prices(["2026-12-18", 5], ["2026-12-21", 6]), fetchedAt: "2026-12-21T22:30:00Z" }, { bar: bar("2026-12-22", 7), previousClose: 6.01 })!.bars, "W");
  assert.equal(changeOf(later[1]!, later[0]), percentChange(7, 5));
});
