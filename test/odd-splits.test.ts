import assert from "node:assert/strict";
import { mock, test } from "node:test";
import { noteOdd, sayOdd } from "../src/server/odd-splits.ts";
import type { ChartAnswer } from "../src/shared/yahoo-chart.ts";

const listing = (...ratios: [number, number][]): ChartAnswer => ({ chart: { result: [{
  meta: { exchangeTimezoneName: "UTC" }, indicators: { quote: [{ open: [], high: [], low: [], close: [], volume: [] }] },
  events: { splits: Object.fromEntries(ratios.map(([numerator, denominator], i) => [i, { date: 86_400 * (i + 1), numerator, denominator }])) },
}] } });

test("each listed split of odd shares is named once, those that were left out apart from those that count", () => {
  const lines: string[] = [], log = mock.method(console, "log", (line: string) => lines.push(line));
  noteOdd("SPUN", listing([1253, 1000], [4, 1]));
  noteOdd("BOTH", listing([1907, 2000]));
  noteOdd("ODD", listing([1, 1.737367], [1, 8]));
  noteOdd("ODD", listing([1, 1.737367]));
  noteOdd("REAL", listing([1, 3.737367], [71, 1000]));
  noteOdd("NONE", { chart: {} });
  sayOdd(Date.parse("1970-01-17T09:00Z"));
  sayOdd();
  log.mock.restore();
  assert.deepEqual(lines, [
    "Listed splits left out as spin-offs, with fewer shares after them 2: ODD 1970-01-02 1:1.737367, BOTH 1970-01-02 1907:2000; with more 1: SPUN 1970-01-02 1253:1000",
    "Listed splits of odd shares that count, new ones to be looked at 1: REAL 1970-01-03 71:1000; older 1: REAL 1970-01-02 1:3.737367"]);
});
