import assert from "node:assert/strict";
import { test } from "node:test";
import { companyKey } from "../src/server/sec.ts";
import { parseSymbols, search } from "../src/server/symbols.ts";
import { aggregate, priceFigures, sma } from "../src/shared/series.ts";

const bar = (time: string, close: number, volume = 100) => ({ time, open: close, high: close + 1, low: close - 1, close, volume });

test("weeks and months are made from days", () => {
  const days = [bar("2026-01-30", 10), bar("2026-02-02", 12), bar("2026-02-03", 11)];
  assert.deepEqual(aggregate(days, "W").map((b) => [b.time, b.high, b.close, b.volume]), [["2026-01-30", 11, 10, 100], ["2026-02-03", 13, 11, 200]]);
  assert.deepEqual(aggregate(days, "M").map((b) => b.time), ["2026-01-30", "2026-02-03"]);
});

test("moving average starts when there is enough", () => {
  assert.deepEqual(sma([1, 2, 3, 4], 3), [null, null, 2, 3]);
});

test("row figures", () => {
  const figures = priceFigures([bar("2025-01-02", 50), bar("2025-12-31", 99), bar("2026-01-05", 110)]);
  assert.equal(figures.yearChange, 120);
  assert.equal(figures.volumeVsAverage, null);
  assert.ok(Math.abs(figures.offHigh - -0.9009) < 0.001);
});

test("the symbol file gives stocks only, and search ranks the symbol first", () => {
  const file = [
    "Nasdaq Traded|Symbol|Security Name|Listing Exchange|ETF|Test Issue",
    "Y|A|Agilent Technologies, Inc. Common Stock|N|N|N",
    "Y|AAPL|Apple Inc. - Common Stock|Q|N|N",
    "Y|ABCW|Abc Corp Warrant|Q|N|N",
    "Y|SPY|SPDR S&P 500|P|Y|N",
    "File Creation Time: 1222202606:00|||||",
  ].join("\n");
  const list = parseSymbols(file);
  assert.deepEqual(list.map((s) => [s.symbol, s.name]), [["A", "Agilent Technologies, Inc."], ["AAPL", "Apple Inc."]]);
  assert.equal(search(list, "a")[0]!.symbol, "A");
  assert.equal(search(list, "apple")[0]!.symbol, "AAPL");
});

test("company names match however they are punctuated", () => {
  assert.equal(companyKey("ARISTA NETWORKS,INC."), companyKey("Arista Networks, Inc."));
  assert.equal(companyKey("ASML Holding N.V."), "asml");
});
