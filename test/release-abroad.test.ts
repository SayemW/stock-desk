import assert from "node:assert/strict";
import { test } from "node:test";
import { readTables } from "../src/shared/html-tables.ts";
import { pairsIn, provenIn, type Release } from "../src/shared/release-abroad.ts";

const table = (rows: string[][]) => `<p>Consolidated income statement (in millions)</p><table>${rows.map((r) => `<tr>${r.map((c) => `<td>${c}</td>`).join("")}</tr>`).join("")}</table>`;
const DAYS = ["03-31", "06-30", "09-30", "12-31"];
/** The release of a quarter, with its rows of sales and more, each with the year before. */
const release = (year: number, quarter: number, rows: [label: string, now: string, before: string][]): Release => {
  const end = `${year}-${DAYS[quarter - 1]}`;
  return { end, pairs: pairsIn(readTables(table([["", `Q${quarter} ${year}`, `Q${quarter} ${year - 1}`], ...rows])), end) };
};
const FOUR = [
  release(2025, 4, [["Net sales", "14 000", "13 000"], ["Net income", "2 400", "2 800"], ["Diluted earnings per share", "1.25", "1.42"]]),
  release(2026, 1, [["Net sales", "13 500", "13 200"], ["Net income", "3 200", "3 600"], ["Diluted earnings per share", "1.70", "1.80"]]),
  release(2026, 2, [["Net sales (USD)", "14 100", "14 050"], ["Net income", "3 100", "4 000"], ["Diluted earnings per share", "1.60", "2.05"]]),
  release(2026, 3, [["Net sales1", "14 522", "13 909"], ["Net income", "1 196", "3 930"], ["Core net income", "4 655", "4 330"], ["Diluted earnings per share", "0.63", "2.02"]]),
];
const sales = { end: "2025-12-31", total: 55_159_000_000 };

test("a release's quarters are taken where those of the year before add up to the year's total", () => {
  assert.deepEqual(FOUR[3]!.pairs.profit.map((p) => [p.now, p.before]), [[1196, 3930]]);
  assert.deepEqual(provenIn(FOUR, sales, "sales"), [
    { end: "2026-09-30", now: 14_522e6, before: 13_909e6 }, { end: "2026-06-30", now: 14_100e6, before: 14_050e6 }, { end: "2026-03-31", now: 13_500e6, before: 13_200e6 },
  ]);
  assert.deepEqual((provenIn(FOUR, { ...sales, total: 13_930_000_000 }, "profit") as object[])[0], { end: "2026-09-30", now: 1196e6, before: 3930e6 });
  // Of earnings per share the four are only about the year's.
  assert.deepEqual((provenIn(FOUR, { ...sales, total: 7.17 }, "eps") as object[])[0], { end: "2026-09-30", now: 0.63, before: 2.02 });
});

test("without all four quarters, or where they don't add up, there is nothing", () => {
  assert.equal(provenIn(FOUR.slice(1), sales, "sales"), "a quarter is missing");
  assert.equal(provenIn(FOUR, { ...sales, total: 55_200_000_000 }, "sales"), "doesn't add up");
  // In another currency than the year's.
  assert.equal(provenIn(FOUR, { ...sales, total: 61_000_000_000 }, "sales"), "doesn't add up");
  assert.equal(provenIn(FOUR, { end: "2024-12-31", total: 1e9 }, "sales"), "a quarter is missing");
});

test("a total goes by the word above its parts, and rows of another name don't mix", () => {
  const { pairs } = release(2026, 3, [["Revenue", "", ""], ["Service revenue", "7,833", "5,468"], ["Sales of goods", "748", "517"], ["", "8,581", "5,985"], ["Cost of revenue", "", ""], ["", "4,646", "3,386"]]);
  assert.deepEqual(pairs.sales.map((p) => [p.label, p.now, p.before]), [["service revenue", 7833, 5468], ["sales of goods", 748, 517], ["revenue", 8581, 5985]]);
  const renamed = FOUR.map((r, i) => (i === 1 ? { ...r, pairs: { ...r.pairs, sales: r.pairs.sales.map((p) => ({ ...p, label: "other sales" })) } } : r));
  assert.equal(provenIn(renamed, sales, "sales"), "a quarter is missing");
});
