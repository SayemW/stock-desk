import assert from "node:assert/strict";
import { test } from "node:test";
import { barValues, facts } from "../src/web/header.ts";

const words = (list: ReturnType<typeof facts>) => list.map((f) => `${f.label} ${f.text}`.trim());

test("the header writes what is known and leaves out what isn't", () => {
  const values = {
    price: 120.5, change: -1.25, volumeVsAverage: 40, avgVolume: 2_500_000, dollarVolume: 301_000_000, offHigh: -3,
    range: 2.345, toPivot: -1.5, marketValue: 4_200_000_000, strength12: 91, groupName: "Software", groupRank: 4, groupCount: 150,
  };
  assert.deepEqual(words(facts(values)), [
    "120.50", "-1.3%", "Vol +40.0%", "Avg vol 2.5M · $301M", "Off high -3.0%", "Range 2.3%", "Buy point 1.5% past",
    "Mkt value $4.2B", "RS 91", "Group Software · 4 of 150",
  ]);
  assert.deepEqual(words(facts({ price: 10, toPivot: 2, marketValue: null }, { partial: true })), ["10.00", "Buy point 2.0% to go"]);
  // At 160 with the buy point at 100: 60% past it, though it would take a fall of 37.5% to be back there.
  assert.deepEqual(words(facts({ toPivot: -37.5 })), ["Buy point 60.0% past"]);
  assert.deepEqual(words(facts({ volumeVsAverage: 5, avgVolume: 9 }, { partial: true, index: true })), ["Prior vol +5.0%"]);
});

test("price facts come from the bars", () => {
  const bars = [100, 102].map((close, i) => ({ time: `2026-01-0${i + 5}`, open: close, high: close, low: close, close, volume: 1000 }));
  const values = barValues({ bars } as never);
  assert.equal(values.price, 102);
  assert.equal(values.change, 2);
  assert.equal(values.toPivot, null);
  assert.deepEqual(barValues({ bars: [] } as never), {});
});
