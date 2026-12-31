import assert from "node:assert/strict";
import { test } from "node:test";
import { aboutText, barValues, facts, groupText, tabTitle, together } from "../src/web/header.ts";

const words = (columns: ReturnType<typeof facts>) => columns.map((column) => column.map((f) => `${f.label} ${f.text}`));

test("the band has at most six figures, in two columns", () => {
  const values = {
    price: 120.5, change: -1.25, volumeVsAverage: 40, avgVolume: 2_500_000, dollarVolume: 301_000_000, offHigh: -3,
    range: 2.345, marketValue: 4_200_000_000, strength12: 91,
  };
  assert.deepEqual(words(facts(values)), [
    ["Market value $4.2B", "Off 52-week high -3.0%", "Average daily range, 21 days 2.3%"],
    ["Volume against its 50-day average +40.0%", "Average volume, 50 days 2.5M", "Average dollar volume, 50 days $301M"],
  ]);
});

test("a figure that isn't known keeps its place, so that nothing moves when it comes", () => {
  assert.deepEqual(words(facts({ offHigh: -3, marketValue: null })), [["Market value —", "Off 52-week high -3.0%", "Average daily range, 21 days —"], ["Volume against its 50-day average —", "Average volume, 50 days —", "Average dollar volume, 50 days —"]]);
});

test("the market value goes with the price of the chart, as in the table", () => {
  const stored = { asOf: "2026-12-22", values: { price: 200, marketValue: 530e9, strength12: 91 } };
  const value = (price: number, change: number | null, from = stored) => Math.round(Number(together(from, { price, change }, "2026-12-23").marketValue) / 1e9);
  assert.equal(value(202, 1), 535);
  assert.equal(value(20.2, 1), 535, "a 10:1 split this morning");
  assert.deepEqual(together(stored, { price: 202, change: 1 }, "2026-12-23"), { price: 202, change: 1, marketValue: 535.3e9, strength12: 91 });
  assert.equal(together({ asOf: null, values: {} }, { price: 202, change: 1 }, "2026-12-23").marketValue, null);
  assert.equal(together(stored, {}, "").marketValue, 530e9);
});

test("an index has neither a market value nor shares that trade", () => {
  assert.deepEqual(words(facts({ volumeVsAverage: 5, avgVolume: 9, offHigh: -1, range: 2 }, { partial: true, index: true })), [["Off 52-week high -1.0%", "Average daily range, 21 days 2.0%"], ["Prior volume against its 50-day average +5.0%"]]);
});

test("the group has its rank where that is known", () => {
  assert.equal(groupText({ groupName: "Software", groupRank: 4, groupCount: 150 }), "Software · 4 of 150");
  assert.equal(groupText({ groupName: "Software", groupRank: null }), "Software");
  assert.equal(groupText({}), "");
});

test("the exchange and the first day of trading stand in the name's hint", () => {
  assert.equal(aboutText({ name: "Broadcom Inc.", exchange: "NASDAQ", firstTrade: "2009-08-06" }), "Broadcom Inc. · NASDAQ · first traded 2009-08-06");
  assert.equal(aboutText({ exchange: "index", firstTrade: null }), "index");
});

test("price figures come from the bars", () => {
  const bars = [100, 102].map((close, i) => ({ time: `2026-01-0${i + 5}`, open: close, high: close, low: close, close, volume: 1000 }));
  const values = barValues({ bars } as never);
  assert.equal(values.price, 102);
  assert.equal(values.change, 2);
  assert.deepEqual(barValues({ bars: [] } as never), {});
});

test("the browser's tab begins with what one looks at", () => {
  assert.deepEqual([tabTitle("AVGO", 388.94), tabTitle("AVGO", null), tabTitle("", null)], ["AVGO 388.94 · Stock Desk", "AVGO · Stock Desk", "Stock Desk"]);
});
