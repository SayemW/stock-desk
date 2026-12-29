import assert from "node:assert/strict";
import { mock, test } from "node:test";
import { noteLeftOut, sayLeftOut } from "../src/server/left-out.ts";
import type { ChartAnswer } from "../src/shared/yahoo-chart.ts";

const listing = (...ratios: [number, number][]): ChartAnswer => ({ chart: { result: [{
  meta: { exchangeTimezoneName: "UTC" }, indicators: { quote: [{ open: [], high: [], low: [], close: [], volume: [] }] },
  events: { splits: Object.fromEntries(ratios.map(([numerator, denominator], i) => [i, { date: 86_400 * (i + 1), numerator, denominator }])) },
}] } });

test("each listed split that was left out is named once, those with fewer shares after them first", () => {
  const lines: string[] = [], log = mock.method(console, "log", (line: string) => lines.push(line));
  noteLeftOut("SPUN", listing([1253, 1000], [4, 1]));
  noteLeftOut("BOTH", listing([1907, 2000]));
  noteLeftOut("ODD", listing([1, 1.737367], [1, 8]));
  noteLeftOut("ODD", listing([1, 1.737367]));
  noteLeftOut("NONE", { chart: {} });
  sayLeftOut();
  sayLeftOut();
  log.mock.restore();
  assert.deepEqual(lines, ["Listed splits left out as spin-offs, with fewer shares after them 2: ODD 1970-01-02 1:1.737367, BOTH 1970-01-02 1907:2000; with more 1: SPUN 1970-01-02 1253:1000"]);
});
