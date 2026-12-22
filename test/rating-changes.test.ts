import assert from "node:assert/strict";
import { test } from "node:test";
import { ratingChanges } from "../scripts/rating-changes.ts";

test("moves, new and lost ratings are counted apart, biggest move first", () => {
  const before = { A: { combined: 50 }, B: { combined: 10 }, C: { combined: null }, D: { combined: 7 }, E: { combined: 9 } };
  const after = { A: { combined: 52 }, B: { combined: 4 }, C: { combined: 1 }, D: { combined: null }, E: { combined: 9 } };
  assert.deepEqual(ratingChanges(before, after, 1), [{
    rating: "combined", both: 3, moved: 2, mean: 8 / 3, gained: 1, lost: 1, biggest: [{ symbol: "B", from: 10, to: 4 }],
  }]);
});
