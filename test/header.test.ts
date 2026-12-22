import assert from "node:assert/strict";
import { test } from "node:test";
import { aboutText, barValues, facts, groupText } from "../src/web/header.ts";

const words = (columns: ReturnType<typeof facts>) => columns.map((column) => column.map((f) => `${f.label} ${f.text}`));

test("the band has at most six figures, in two columns", () => {
  const values = {
    price: 120.5, change: -1.25, volumeVsAverage: 40, avgVolume: 2_500_000, dollarVolume: 301_000_000, offHigh: -3,
    range: 2.345, marketValue: 4_200_000_000, strength12: 91,
  };
  assert.deepEqual(words(facts(values)), [
    ["Market value $4.2B", "Off high -3.0%", "Daily range 2.3%"],
    ["Volume vs average +40.0%", "Average volume 2.5M", "In dollars $301M"],
  ]);
});

test("a figure that isn't known keeps its place, so that nothing moves when it comes", () => {
  assert.deepEqual(words(facts({ offHigh: -3, marketValue: null })), [["Market value —", "Off high -3.0%", "Daily range —"], ["Volume vs average —", "Average volume —", "In dollars —"]]);
});

test("an index has neither a market value nor shares that trade", () => {
  assert.deepEqual(words(facts({ volumeVsAverage: 5, avgVolume: 9, offHigh: -1, range: 2 }, { partial: true, index: true })), [["Off high -1.0%", "Daily range 2.0%"], ["Prior volume vs average +5.0%"]]);
});

test("the group has its rank where that is known", () => {
  assert.equal(groupText({ groupName: "Software", groupRank: 4, groupCount: 150 }), "Software · 4 of 150");
  assert.equal(groupText({ groupName: "Software", groupRank: null }), "Software");
  assert.equal(groupText({}), "");
});

test("the exchange and the first day of trading stand in the name's hint", () => {
  assert.equal(aboutText({ name: "Broadcom Inc.", exchange: "NASDAQ", firstTrade: "2009-08-06" }), "NASDAQ · first traded 2009-08-06");
  assert.equal(aboutText({ exchange: "index", firstTrade: null }), "index");
});

test("price figures come from the bars", () => {
  const bars = [100, 102].map((close, i) => ({ time: `2026-01-0${i + 5}`, open: close, high: close, low: close, close, volume: 1000 }));
  const values = barValues({ bars } as never);
  assert.equal(values.price, 102);
  assert.equal(values.change, 2);
  assert.deepEqual(barValues({ bars: [] } as never), {});
});
