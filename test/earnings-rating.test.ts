import assert from "node:assert/strict";
import { test } from "node:test";
import { adjustedParts, earningsGrowth } from "../src/shared/earnings-rating.ts";
import type { Company, Period } from "../src/shared/types.ts";

const p = (end: string, eps: number | null) => ({ end, eps, sales: null }) as Period;
const ends = ["2025-03-31", "2025-06-30", "2025-09-30", "2025-12-31", "2026-03-31", "2026-06-30", "2026-09-30"];
const company = (quarters: (number | null)[], years: number[] = []) => ({
  symbol: "A", quarters: quarters.map((eps, i) => p(ends[i]!, eps)), years: years.map((eps, i) => p(`${2026 - years.length + i}-12-31`, eps)),
}) as Company;
const today = Date.parse("2026-12-22");
const growth = (c: Company) => {
  const found = earningsGrowth(c, today);
  assert.ok(typeof found !== "string", String(found));
  return found;
};

test("three quarters on a year before, and growth over three and five years", () => {
  const g = growth(company([1, -1, 1, 1, 1.5, 1, 2], [0.25, 0.5, 1, 2, 4, 8]));
  assert.deepEqual([g.latest, g.before, g.earlier, g.years3, g.years5], [1, 2, 0.5, 1, 1]);
});

test("the latest four quarters come before fiscal years where they reach back", () => {
  const c = company([1, 1, 1, 1, 1, 1, 1], [1, 1, 1, 1, 1, 1]);
  const four = (then: number, years: number) => ({ eps: { end: "2026-09-30", now: 8, then, years }, sales: null });
  const g = growth({ ...c, trailing: four(1, 3), trailing5: four(-1, 5) });
  assert.deepEqual([g.years3, g.years5], [1, null]);
  // Two years where that's all there is, but never for five.
  const short = growth(company([1, 1, 1, 1, 1, 1, 1], [1, 2, 4]));
  assert.deepEqual([short.years3, short.years5], [1, null]);
});

test("steadier earnings are higher, and need five totals of four quarters", () => {
  const quarters = (list: number[]) => list.map((eps, i) => p(new Date(Date.UTC(2024, 9 + 3 * i, 0)).toISOString().slice(0, 10), eps));
  const steady = (list: number[]) => growth({ ...company([]), quarters: quarters(list) }).steady;
  assert.ok(steady([1, 1, 1, 1, 1.1, 1.1, 1.1, 1.1, 1.2])! > steady([1, 3, 0, 1, 4, 0, 1, 5, 0])!);
  assert.equal(growth(company([1, 1, 1, 1, 1, 1, 1])).steady, null);
});

test("a quarter missing leaves the others, and the unrated say why", () => {
  const g = growth(company([1, 0, null, 1, 1, 2, 1]));
  assert.deepEqual([g.latest, g.before, g.earlier], [null, null, 0]);
  assert.match(String(earningsGrowth(company([]), today)), /no earnings per share/);
  assert.match(String(earningsGrowth(company([], [1]), today)), /only by the year/);
  assert.match(String(earningsGrowth(company([1]), today)), /over 200 days old/);
  assert.match(String(earningsGrowth({ ...company([]), quarters: [p("2026-09-30", 1)] }, today)), /no earlier earnings/);
});

test("adjusted earnings go before official ones, each where it's there, and only when they're used", () => {
  const c = { ...company([1, 1, 1, 1, 1, 1, 1], [1, 1, 1, 1, 1, 1]), adjusted: {
    quarters: [{ end: "2026-09-26", now: 3, before: 2 }, { end: "2026-06-30", now: -1, before: -2 }, { end: "2026-03-31", now: 1, before: 0 }],
    growth: { end: "2026-09-30", now: 8, then: 1 },
  } };
  const used = earningsGrowth(c, today, true);
  assert.ok(typeof used !== "string");
  // Nothing can be said on a quarter before of zero, so that one stays official.
  assert.deepEqual([used.latest, used.before, used.earlier, used.years3, used.years5], [0.5, 0.5, 0, 1, 0]);
  assert.deepEqual(adjustedParts(c, true), ["latest", "before", "years3", "profit"]);
  assert.deepEqual(earningsGrowth(c, today, false), earningsGrowth({ ...c, adjusted: undefined }, today, true));
  assert.deepEqual(adjustedParts(c, false), []);
});

test("an adjusted start of three years ago without a profit gives no rate, and one up to another quarter isn't used", () => {
  const c = company([1, 1, 1, 1, 1, 1, 1], [1, 1, 1, 1, 1, 1]);
  const years3 = (growthFrom: { end: string; now: number; then: number }) => {
    const found = earningsGrowth({ ...c, adjusted: { quarters: [], growth: growthFrom } }, today, true);
    return typeof found === "string" ? found : found.years3;
  };
  assert.equal(years3({ end: "2026-09-30", now: 1, then: -1 }), null);
  assert.equal(years3({ end: "2026-09-26", now: 8, then: 1 }), 1);
  assert.equal(years3({ end: "2026-06-30", now: 8, then: 1 }), 0);
});

test("growth over three years of more than double a year counts as missing, as it began at next to nothing", () => {
  const years3 = (then: number) => growth(company([1, 1, 1, 1, 1, 1, 1], [then, 1, 1, 8])).years3;
  assert.deepEqual([years3(1), years3(0.9), years3(-1)], [1, null, null]);
});

test("a profit is what the latest four quarters add up to, and unknown with fewer in a row", () => {
  const profit = (list: (number | null)[]) => growth(company(list)).profit;
  assert.deepEqual([profit([1, 1, 1, -2, 1, 1, 1]), profit([1, 1, 1, -4, 1, 1, 1]), profit([1, 1, 1, null, 1, 1, 1])], [1, 0, null]);
});
