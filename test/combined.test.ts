import test from "node:test";
import assert from "node:assert/strict";
import { combine, priceParts } from "../src/shared/combined.ts";
import { groupRating } from "../src/shared/formulas.ts";
import { rankGroups } from "../src/shared/groups.ts";

test("strongest industry gets 99 and singleton or invalid groups have no rating", () => {
  assert.deepEqual([1, 2, 3].map(rank => groupRating(rank, 3)), [99, 50, 1]);
  assert.equal(groupRating(1, 1), null);
  assert.equal(groupRating(0, 4), null);
  assert.equal(groupRating(4, 3), null);
});

const groups = rankGroups([..."ABCDEFG"].map((symbol, i) => ({ symbol, industry: i < 4 ? "Tools" : "Food", score: i === 3 ? null : i })),
  [{ name: "Food", score: 0.2 }, { name: "Tools", score: 0.1 }]);
const company = (earnings: number | null = 50, business: string | null = "C") => ({ earnings, business });
const part = { buying: "C", offHigh: -0.1 };
/** Combines stocks by symbol, all with the same parts from their prices. */
function combined(ranks: Record<string, ReturnType<typeof company>>, strength: Record<string, number | null>, parts = new Map(Object.keys(ranks).map((s) => [s, part]))) {
  return combine(groups, {
    date: "2026-12-21", ranked: 3, prior: [], counts: { months3: 3, months6: 3, months12: 3 },
    ratings: Object.fromEntries(Object.entries(strength).map(([s, months12]) => [s, { months3: 50, months6: 50, months12 }])),
  }, { ranks }, parts);
}

test("only stocks with a strength and an earnings rating are rated and ranked", () => {
  const report = combined(
    { A: company(), E: company(), D: company(), B: company(null), Z: company(50, null) }, { A: 50, E: 50, D: null, B: 99, Z: 10 });
  // E's group is the stronger one; Z is in none, and its strength is the lowest.
  assert.deepEqual(report.combined, { A: 34, E: 67, D: null, B: null, Z: 1 });
  assert.equal(report.count, 3);
  assert.deepEqual([report.industry.D, report.industry.E, report.industry.Z], [1, 99, undefined]);
});

test("equal sums share a rating, and small differences count", () => {
  const ranks = { A: company(), B: company(), C: company() };
  const parts = new Map([["A", part], ["B", part], ["C", { ...part, offHigh: -0.0999 }]]);
  assert.deepEqual(combined(ranks, { A: 50, B: 50, C: 50 }, parts).combined, { A: 1, B: 1, C: 67 });
});

test("the distance from the high is over 252 days, and a day still trading gives no letter", () => {
  const bars = Array.from({ length: 300 }, (_, i) => ({ time: String(i), open: 9, high: i === 47 ? 100 : i === 48 ? 20 : 10, low: 8, close: 9, volume: 10 }));
  const { parts, add } = priceParts();
  add("X", bars);
  add("Y", [...bars.slice(0, 50), { ...bars[50]!, close: 10, partial: true }]);
  add("Z", []);
  assert.equal(parts.get("X")!.offHigh, 9 / 20 - 1);
  assert.equal(parts.get("X")!.buying, "C-");
  assert.deepEqual(parts.get("Y"), { buying: null, offHigh: 10 / 100 - 1 });
  assert.equal(parts.has("Z"), false);
});
