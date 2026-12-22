import assert from "node:assert/strict";
import { test } from "node:test";
import { stocksOf, type Measured, type Ranks } from "../src/server/measures.ts";
import { meets, pack, priceValues, ruleKey, validRule } from "../src/shared/measures.ts";
import { trendReport } from "../src/shared/stocks.ts";
import { TREND_REPORTS } from "../src/shared/trend-reports.ts";
import type { Bar } from "../src/shared/types.ts";

const bars = (closes: number[]): Bar[] => closes.map((close, i) =>
  ({ time: new Date(Date.UTC(2024, 0, 1 + i)).toISOString().slice(0, 10), open: close, high: close, low: close, close, volume: 200_000 }));
const rising = (closes: number[]) => priceValues(pack(bars(closes)), new Map()).average200Rising;
const flat = (n: number, at = 100) => Array<number>(n).fill(at);
const up = (n: number, from = 100) => Array.from({ length: n }, (_, i) => from + i + 1);

test("months of a rising 200-day average are counted back from the latest, 20 sessions each", () => {
  assert.equal(rising(flat(219)), null, "one average, and none before it");
  assert.equal(rising(flat(400)), 0, "level isn't rising");
  assert.equal(rising([...flat(300), ...up(20)]), 1);
  assert.equal(rising([...flat(300), ...up(60)]), 3);
  assert.equal(rising([...flat(300), ...up(100)]), 5);
  assert.equal(rising(up(500)), 8, "it isn't counted further");
  assert.equal(rising(up(240)), 2, "no more than there are");
  assert.equal(rising([...up(300), ...flat(150, 1)]), 0);
});

function measured(stocks: Record<string, number[]>): Measured {
  const all = Object.entries(stocks).map(([symbol, closes]) => {
    const series = pack(bars(closes));
    return [symbol, { symbol, name: symbol, earned: null, unsteady: null, series, values: priceValues(series, new Map()) }] as const;
  });
  return { stocks: new Map(all), snapshot: { asOf: all[0]![1].series.time.at(-1)!, updated: null }, marketMultiple: null } as unknown as Measured;
}
const ranks = (of: Record<string, number>) => ({ grades: null, prices: { ratings: Object.fromEntries(Object.entries(of).map(([s, r]) => [s, { months12: r }])) }, groups: new Map() }) as unknown as Ranks;

test("the two reports divide a young trend from an old one, and need a strong RS Rating", () => {
  const all = measured({ OLD: [...flat(280), ...up(120)], YOUNG: [...flat(340), ...up(60)], FLAT: flat(400), WEAK: [...flat(280), ...up(120)] });
  const of = (name: keyof typeof TREND_REPORTS) => trendReport(stocksOf(ranks({ OLD: 90, YOUNG: 95, FLAT: 99, WEAK: 69 }), all), name).rows.map((r) => r.symbol);
  assert.deepEqual(of("trend-5-months"), ["OLD"]);
  assert.deepEqual(of("trend-1-month"), ["YOUNG"]);
});

test("their rules are ones a screen can have", () => {
  for (const { rules } of Object.values(TREND_REPORTS)) {
    for (const rule of rules) assert.ok(validRule(rule) && !meets(rule, null), ruleKey(rule));
  }
});
