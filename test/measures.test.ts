import assert from "node:assert/strict";
import { test } from "node:test";
import { readTable, shortTable } from "../src/shared/files.ts";
import { lossKey, yearKey } from "../src/shared/measure-types.ts";
import { growthValues, MEASURES, meets, overPeriod, pack, parseKey, priceValues, ruleKey, unsteadiness, validRule } from "../src/shared/measures.ts";
import { fromTable, growthIn, values } from "../src/shared/stocks.ts";
import type { Bar, Period } from "../src/shared/types.ts";

const bar = (i: number, close: number): Bar => ({
  time: new Date(Date.UTC(2025, 0, 1 + i)).toISOString().slice(0, 10),
  open: close, high: close + 1, low: close - 1, close, volume: 1000,
});
const rising = Array.from({ length: 300 }, (_, i) => bar(i, 100 + i));

test("each measure has its own id, and periods are read from the key", () => {
  assert.equal(new Set(MEASURES.map((m) => m.id)).size, MEASURES.length);
  assert.equal(parseKey("changeOver:3:w")?.n, 3);
  assert.equal(parseKey("changeOver")?.n, 4);
  assert.equal(parseKey("vsAverage:3:m"), null);
  assert.equal(parseKey("price:3:d"), null);
  assert.equal(parseKey("nothing"), null);
  assert.equal(ruleKey({ measure: "changeOver", n: 2, unit: "m" }), "changeOver:2:m");
});

test("a rule needs the limits its measure takes, and a missing value fails it", () => {
  assert.ok(validRule({ measure: "price", min: 10 }));
  assert.ok(validRule({ measure: "business", grades: ["A", "B"] }));
  assert.ok(!validRule({ measure: "business", grades: ["F"] }));
  assert.ok(!validRule({ measure: "pressure", grades: ["A"] }), "not shown any more");
  assert.ok(!validRule({ measure: "industryRating", min: 60 }), "not shown any more");
  assert.ok(!validRule({ measure: "business", grades: ["A+"] }));
  assert.ok(validRule({ measure: "longAverages", is: false }));
  assert.ok(validRule({ measure: "firstTrade", from: "2025-01-01" }));
  assert.ok(!validRule({ measure: "price" }));
  assert.ok(!validRule({ measure: "business", min: 1 }));
  assert.ok(!validRule({ measure: "description", min: 1 }));
  assert.ok(!meets({ measure: "longAverages", is: false }, null));
  assert.ok(meets({ measure: "longAverages", is: false }, false));
  assert.ok(meets({ measure: "price", min: 10, max: 20 }, 20));
  assert.ok(!meets({ measure: "firstTrade", to: "2020-01-01" }, "2021-05-04"));
});

test("price measures from daily bars", () => {
  const series = pack(rising);
  const v = priceValues(series, new Map(rising.map((b) => [b.time, 50])));
  assert.equal(v.price, 399);
  assert.equal(v.longAverages, true);
  assert.equal(v.lineHigh, true);
  assert.equal(v.avgVolume, 1000);
  // The average has the latest full day in it, and what that day is compared with hasn't.
  const busy = priceValues(pack([...rising.slice(0, -1), { ...rising.at(-1)!, volume: 6000 }]), new Map());
  assert.deepEqual([busy.avgVolume, busy.volumeVsAverage], [1100, 500]);
  assert.equal(v.dollarVolume, 1000 * (350 + 399) / 2);
  assert.equal(v.closingRange, 50);
  assert.equal(overPeriod(series, "changeOver", 1, "w"), ((399 - 394) / 394) * 100);
  assert.equal(overPeriod(series, "vsAverage", 3, "d"), ((399 - 398) / 398) * 100);
  assert.equal(overPeriod(series, "changeOver", 24, "m"), null);
});

const quarter = (i: number, eps: number): Period => ({
  start: "", end: new Date(Date.UTC(2024, 3 * i + 3, 0)).toISOString().slice(0, 10), eps, sales: 1,
  epsChange: i, salesChange: null, epsDerived: false, salesDerived: false, announced: null,
});

test("quarters are counted back from the latest, and only while it is recent", () => {
  const list = [1, 2, 3, 4, 5].map((e, i) => quarter(i, e));
  const today = Date.parse(list.at(-1)!.end);
  const v = growthValues(list, [], today);
  assert.deepEqual([v.epsChange0, v.epsChange1, v.epsSpeeding], [4, 3, true]);
  assert.equal(growthValues(list, [], today + 201 * 86_400_000).epsChange0, null);
});

test("a margin of the fiscal year is marked as such, in a table from before that was named for every company", () => {
  const table = { asOf: "2026-12-21", updated: "", symbols: ["A", "B", "C"], names: ["Aa", "Bb", "Cc"], columns: { netMargin: [44.6, 26.8, null] } };
  const marked = (columns: object) => values(fromTable({ ...table, columns: { ...table.columns, ...columns } }), { symbols: table.symbols, ids: ["netMargin"] }).rows.map((r) => r.values[yearKey("netMargin")]);
  assert.deepEqual(marked({ [yearKey("netMargin")]: [true, null, null] }), [true, undefined, undefined]);
  assert.deepEqual(marked({}), [true, true, undefined]);
});

test("a change from a loss is marked from the quarter to a row of the table, and nothing else is", () => {
  const quarters = [quarter(0, 1), { ...quarter(1, 2), epsFromLoss: true as const }, quarter(2, 3)], today = Date.parse(quarters.at(-1)!.end);
  const v = growthValues(quarters, [{ ...quarter(2, 3), epsFromLoss: true }], today);
  assert.deepEqual(Object.keys(v).filter((key) => key.startsWith("loss:")), ["loss:yearEpsChange", "loss:epsChange1"]);
  const table = { asOf: "2026-12-21", updated: "", symbols: ["A", "B"], names: ["Aa", "Bb"], columns: { epsChange0: [125, 10], [lossKey("epsChange0")]: [true, null] } };
  const stocks = fromTable(readTable(shortTable(table)));
  assert.deepEqual(values(stocks, { symbols: ["A", "B"], ids: ["epsChange0"] }).rows.map((r) => r.values), [{ epsChange0: 125, "loss:epsChange0": true }, { epsChange0: 10 }]);
  assert.deepEqual([0, 1].map((i) => growthIn((key) => stocks.value(i, key)).epsFromLoss), [true, undefined]);
});

test("steadier earnings stray less from their line", () => {
  const steady = unsteadiness(Array.from({ length: 9 }, (_, i) => quarter(i, 1 + i / 10)))!;
  const jumpy = unsteadiness([1, 3, 1, 1, 0, 4, 1, 5, 0].map((e, i) => quarter(i, e)))!;
  assert.ok(steady < 0.01 && jumpy > steady);
  assert.equal(unsteadiness(Array.from({ length: 7 }, (_, i) => quarter(i, 1))), null);
});

test("a whole letter in a rule takes in its + and -", () => {
  const rule = { measure: "business", grades: ["A", "C"] };
  assert.deepEqual(["A+", "A", "A-", "B+", "C-", "E", null].map((v) => meets(rule, v)), [true, true, true, false, true, false, false]);
});
