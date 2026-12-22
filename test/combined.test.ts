import test from "node:test";
import assert from "node:assert/strict";
import { groupRating, combinedRatings } from "../src/shared/combined.ts";

test("strongest industry gets 99 and singleton or invalid groups have no rating", () => {
  assert.deepEqual([1, 2, 3].map(rank => groupRating(rank, 3)), [99, 50, 1]);
  assert.equal(groupRating(1, 1), null);
  assert.equal(groupRating(0, 4), null);
  assert.equal(groupRating(4, 3), null);
});

test("equal sums share a rank, small differences survive and incomplete rows stay out", () => {
  const a = { symbol: "A", strength: 80, earnings: 40, industry: 60 };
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
