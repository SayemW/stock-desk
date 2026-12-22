import assert from "node:assert/strict";
import { test } from "node:test";
import { readTable, shortTable, type Table } from "../src/shared/files.ts";
import { BEFORE, fromTable, justReported, readAsked, readScreen, resultsExpected, screen, topRated, values } from "../src/shared/stocks.ts";

const TODAY = "2026-12-21";
/** Four stocks: one that hasn't traded today, and one whose company hasn't been read. */
const table: Table = {
  asOf: TODAY, updated: "2026-12-21T22:30:00.000Z", symbols: ["A", "B", "OLD", "NEW"], names: ["Aa", "Bb", "Oo", "Nn"],
  columns: {
    priceDay: [TODAY, TODAY, "2026-12-18", TODAY], partial: [false, true, false, false], epsEstimated: [null, true, null, null],
    price: [50, 20, 90, 11], change: [1.5, -2, 3, 0.25], avgVolume: [2e6, 3e6, 4e6, 5e6], offHigh: [-1, -30, -2, -5], volumeVsAverage: [10, 20, 30, 40],
    "changeOver:12:m": [80, 10, 5, null], epsChange0: [25, -5, 40, null], salesChange0: [12, 3, 4, null], marketValue: [1e9, 5e9, 2e9, null],
    combined: [99, 97, 98, null], strength12: [90, 99, 95, 85], earnings: [95, 81, 99, null],
    reported: ["2026-12-18", "2026-12-21", "2026-12-18", null], sinceResults: [4, 2, 1, null], resultsFiled: [true, false, true, null],
    expected: ["2026-12-30", "2026-12-29", "2026-12-23", null],
  },
};
/** As the browser gets it. */
const stocks = fromTable(readTable(JSON.parse(JSON.stringify(shortTable(table)))));

test("a screen looks at the stocks that traded on the latest day, and a stock without a value fails", () => {
  const found = screen(stocks, { rules: [{ measure: "strength12", min: 80 }, { measure: "epsChange0", min: -10 }, { measure: "price", max: 30 }], columns: ["change"] });
  assert.deepEqual([found.asOf, found.total, found.after], [TODAY, 3, [3, 2, 1]]);
  assert.deepEqual(found.rows, [{ symbol: "B", name: "Bb", values: { change: -2, strength12: 99, epsChange0: -5, price: 20, epsEstimated: true } }]);
});

test("the table's values come in the order asked for, with each stock's own day", () => {
  const { rows } = values(stocks, { symbols: ["OLD", "NOWHERE", "B"], ids: ["price", "changeOver:12:m"] });
  assert.deepEqual(rows, [
    { symbol: "OLD", name: "Oo", values: { price: 90, "changeOver:12:m": 5 }, priceDay: "2026-12-18", partial: false, before: null },
    { symbol: "B", name: "Bb", values: { price: 20, "changeOver:12:m": 10, epsEstimated: true }, priceDay: TODAY, partial: true, before: null },
  ]);
});

test("what today's whole-day figures need comes back from the table's columns", () => {
  const before = [{ day: "2026-12-18", close: 9.5, fifty: { average: 1000, volume: 48000, dollars: 5e6, up: 700, down: 0 }, ranges: 41.25 }, { day: "2026-12-18", close: 3, fifty: null, ranges: null }];
  const columns = Object.fromEntries(Object.entries(BEFORE).map(([key, of]) => [key, [...before.map(of), null, null]]));
  const { rows } = values(fromTable(readTable(shortTable({ ...table, columns: { ...table.columns, ...columns } }))), { symbols: ["A", "B", "OLD"], ids: [] });
  assert.deepEqual(rows.map((r) => r.before), [...before, null]);
});

test("a period without a column is worked out from the closes, and is left out where there are none", () => {
  const asked = { symbols: ["A", "B"], ids: ["changeOver:2:d", "vsAverage:3:d"] };
  const closes = (symbol: string) => (symbol === "A" ? { time: ["2026-12-17", "2026-12-18", TODAY], close: [40, 60, 50] } : null);
  const { rows } = values(fromTable(table, closes), asked);
  assert.deepEqual(rows.map((r) => r.values), [{ "changeOver:2:d": 25, "vsAverage:3:d": 0 }, { epsEstimated: true }]);
  assert.deepEqual(values(stocks, asked).rows[0]!.values, {});
});

test("the usual period is found with its length named or left out", () => {
  const usual = (key: string) => fromTable({ ...table, columns: { [key]: [7, 8, 9, 10] } });
  for (const [has, asked] of [["vsAverage", "vsAverage:50:d"], ["vsAverage:50:d", "vsAverage"], ["changeOver", "changeOver:4:w"]]) assert.equal(usual(has!).value(1, asked!), 8);
  assert.equal(usual("vsAverage").value(1, "vsAverage:50:w"), undefined);
});

test("the reports that go by measures and ratings come from the table too", () => {
  assert.deepEqual(justReported(stocks).rows.map((r) => [r.symbol, r.epsChange, r.awaiting]), [["B", null, true], ["A", 25, undefined]]);
  assert.deepEqual(resultsExpected(stocks).rows.map((r) => r.symbol), ["B", "A"]);
  const top = topRated(stocks);
  assert.deepEqual(top.rows, [
    { symbol: "A", name: "Aa", price: 50, change: 1.5, volumeVsAverage: 10, offHigh: -1, yearChange: 80, epsChange: 25, salesChange: 12 },
    { symbol: "B", name: "Bb", price: 20, change: -2, volumeVsAverage: 20, offHigh: -30, yearChange: 10, epsChange: -5, salesChange: 3, epsEstimated: true },
  ]);
  assert.equal(top.covered, 3);
});

test("before anything is loaded there is nothing, and what is asked for wrongly is said", () => {
  const none = fromTable({ asOf: "", updated: "", symbols: [], names: [], columns: {} });
  assert.deepEqual(screen({ ...none, asOf: null }, { rules: [], columns: [] }), { asOf: null, updated: "", total: 0, after: [], known: [], rows: [] });
  assert.equal(readScreen({ rules: [{ measure: "nothing" }] }), "Invalid screen rules");
  assert.equal(readScreen({ rules: [], columns: ["price:3:d"] }), "Unknown measure");
  assert.equal(readAsked({ ids: ["price"] }), "Choose symbols");
  assert.deepEqual(readAsked({ symbols: ["A", 7], ids: [] }), { symbols: ["A", "7"], ids: [] });
});
