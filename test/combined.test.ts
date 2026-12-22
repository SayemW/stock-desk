import { combine } from "../src/shared/combined.ts";
import { rankGroups } from "../src/shared/groups.ts";
import test from "node:test";
import assert from "node:assert/strict";
import { combinedRatings } from "../src/shared/combined.ts";
import { groupRating } from "../src/shared/formulas.ts";

test("strongest industry gets 99 and singleton or invalid groups have no rating", () => {
  assert.deepEqual([1, 2, 3].map(rank => groupRating(rank, 3)), [99, 50, 1]);
  assert.equal(groupRating(1, 1), null);
  assert.equal(groupRating(0, 4), null);
  assert.equal(groupRating(4, 3), null);
});

test("equal sums share a rank, small differences survive and incomplete rows stay out", () => {
  const a = { symbol: "A", strength: 80, earnings: 40, industry: 60, business: 50 };
  const ranks = combinedRatings([
    a, { ...a, symbol: "B", strength: 40, earnings: 80 },
    { ...a, symbol: "C", industry: 61 },
    { ...a, symbol: "D", earnings: null },
    { ...a, symbol: "E", industry: null },
    { ...a, symbol: "F", strength: null },
  ]);
  assert.deepEqual(Array.from(ranks.values(), r => r.combined), [26, 26, 99, null, null, null]);
  assert.equal(combinedRatings([a]).get("A")?.combined, null);
});

test("group membership is independent of individual eligibility for the combined score", () => {
  const groups = rankGroups(["A", "B", "C", "D", "E", "F", "G"].map((symbol, i) => ({
    symbol, industry: i < 4 ? "Tools" : "Food", score: i === 3 ? null : i,
  })), [{ name: "Food", score: 0.2 }, { name: "Tools", score: 0.1 }]);
  const price = { months3: 50, months6: 50, months12: 50 };
  const company = { earnings: 50, sales: 50, margin: 50, roe: 50 };
  const report = combine(groups, {
    ranked: 3, prior: [], hidden: {}, ratings: { A: price, E: price, D: { ...price, months12: null } },
    counts: { months3: 3, months6: 3, months12: 2 }, date: "2026-12-21",
  }, {
    ranks: { A: company, E: company, D: company },
    counts: { earnings: 3, sales: 3, margin: 3, roe: 3 },
  });
  assert.equal(report.industry.D, 1);
  assert.equal(report.industry.E, 99);
  assert.equal(report.count, 2);
  assert.deepEqual(report.combined, { A: 1, D: null, E: 99 });
});

test("a company with no sales or return figures is placed low on them, not left out", () => {
  const a = { symbol: "A", strength: 50, earnings: 50, industry: 50, business: 80 };
  const ranks = combinedRatings([a, { ...a, symbol: "B", business: null }]);
  assert.ok(ranks.get("A")!.combined! > ranks.get("B")!.combined!);
});

test("a strength rating that isn't shown still counts in the combined one", () => {
  const symbols = ["A", "B", "C"];
  const groups = rankGroups(["A", "B", "C", "D", "E", "F", "G"].map((symbol, i) => ({ symbol, industry: i < 4 ? "Tools" : "Food", score: i })),
    [{ name: "Food", score: 0.2 }, { name: "Tools", score: 0.1 }]);
  const company = { earnings: 50, sales: 50, margin: 50, roe: 50 };
  const companies = { ranks: Object.fromEntries(symbols.map((s) => [s, company])), counts: { earnings: 3, sales: 3, margin: 3, roe: 3 } };
  const strength = (hidden: Record<string, number>) => combine(groups, {
    date: "2026-01-01", ranked: 3, counts: { months3: 3, months6: 3, months12: 3 }, prior: [], hidden,
    ratings: Object.fromEntries(symbols.map((s, i) => [s, { months3: 9, months6: 9, months12: s in hidden ? null : 20 + 30 * i }])),
  }, companies).combined;
  assert.deepEqual(strength({ B: 50 }), strength({}));
  assert.deepEqual(strength({}), { A: 1, B: 50, C: 99 });
});
