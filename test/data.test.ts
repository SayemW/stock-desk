import assert from "node:assert/strict";
import { test } from "node:test";
import { companyKey } from "../src/server/sec.ts";
import { parseChart } from "../src/server/yahoo.ts";
import { parseSymbols, search } from "../src/server/symbols.ts";
import { aggregate, priceFigures, sma, turns } from "../src/shared/series.ts";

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
  assert.equal(companyKey("American Tower Corporation (REIT)"), companyKey("AMERICAN TOWER CORP /MA/"));
});

test("preferred shares and notes are left out, but not Preferred Bank or partnerships", () => {
  const rows = [
    ["PFBC", "Preferred Bank - Common Stock"],
    ["ET", "Energy Transfer LP Common Units"],
    ["ITUB", "Itau Unibanco American Depositary Shares (Each repstg 500 Preferred shares)"],
    ["AAAP", "Some Bank - Depositary Shares, each representing a 1/40th interest in a share of Preferred Stock"],
    ["FFC", "Flaherty & Crumrine Preferred and Income Securities Fund"],
    ["BLUU", "Blue Water Acquisition Corp. III - Unit."],
    ["CICB", "CION Investment Corporation 7.50% Notes due 2029"],
  ];
  const file = ["Symbol|Security Name|Listing Exchange|ETF|Test Issue", ...rows.map(([s, n]) => `${s}|${n}|N|N|N`)].join("\n");
  assert.deepEqual(parseSymbols(file).map((s) => s.symbol), ["PFBC", "ET", "ITUB"]);
});

test("spin-offs that Yahoo lists as splits aren't counted", () => {
  const ratios = [[4, 1], [3, 2], [21, 20], [1, 8], [1128, 1000], [1196, 1000], [1253, 1000], [1061, 1000]];
  const splits = Object.fromEntries(ratios.map(([numerator, denominator], i) => [i, { date: 86_400 * (i + 1), numerator: numerator!, denominator: denominator! }]));
  const history = parseChart("X", { chart: { result: [{
    meta: { exchangeTimezoneName: "UTC" }, timestamp: [0], events: { splits },
    indicators: { quote: [{ open: [1], high: [1], low: [1], close: [1], volume: [1] }] },
  }] } });
  assert.deepEqual(history.splits.map((s) => s.ratio), [4, 1.5, 1.05, 0.125]);
});

test("turns are the highs and lows of the bars around them, not the latest ones", () => {
  const bars = [5, 9, 6, 4, 4, 7, 8, 12].map((v, i) => ({ time: String(i), open: v, high: v, low: v, close: v, volume: 1 }));
  assert.deepEqual(turns(bars, 2), { highs: [1], lows: [0, 3] });
});
