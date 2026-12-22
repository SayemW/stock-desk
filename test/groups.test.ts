import assert from "node:assert/strict";
import { test } from "node:test";
import { rankGroups } from "../src/shared/groups.ts";

test("groups rank by their stocks' weighted score, and thin or unknown ones are left out", () => {
  const m = (symbol: string, industry: string, score: number | null) => ({ symbol, industry, score });
  const groups = rankGroups([
    m("A", "Low", 0.1), m("B", "Low", 0.2), m("C", "Low", 0.3),
    m("D", "High", 0.5), m("E", "High", 0.6), m("F", "High", null), m("G", "High", 0.4),
    m("H", "Thin", 5), m("I", "Thin", 5),
    m("J", "", 1), m("K", "", 1), m("L", "", 1),
  ]);
  assert.deepEqual(groups.map((g) => [g.name, +g.score.toFixed(6), g.rank, g.of]), [["High", 0.5, 1, 2], ["Low", 0.2, 2, 2]]);
  assert.deepEqual(groups[0]!.members.map((x) => x.symbol), ["E", "D", "G", "F"]);
});
