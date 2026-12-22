import assert from "node:assert/strict";
import { test } from "node:test";
import { groupIndexes, strongestGroups, type Holding } from "../src/shared/group-index.ts";
import { rankGroups } from "../src/shared/groups.ts";

const holding = (industry: string, shares: number | null, ...close: number[]): Holding =>
  ({ industry, counts: shares ? [{ from: "", shares }] : [], part: 1, close: Float64Array.from(close), first: Math.max(0, close.findIndex((c) => c > 0)) });
const calendar = (days: number) => Array.from({ length: days }, (_, i) => new Date(Date.UTC(2026, 0, 1 + i)).toISOString().slice(0, 10));
const rounded = (values: Iterable<number>) => Array.from(values, (v) => +v.toFixed(6));

test("a group's index moves by its stocks' changes, weighted by market value the day before", () => {
  const index = groupIndexes([
    holding("G", 3, 10, 20, 20), // 30 of market value, then 60
    holding("G", 1, 10, 10, 5), // 10, then 10
  ], calendar(3)).get("G")!;
  assert.deepEqual(rounded(index.value), rounded([1, 1.75, 1.75 * (1 - 5 / 70)]));
  assert.deepEqual([...index.stocks], [0, 2, 2]);
});

test("a stock under $5, without a share count or before its first day doesn't move the index", () => {
  const steady = holding("G", 1, 10, 10, 10);
  const others = [holding("G", 1e6, 4, 8, 8), holding("G", null, 10, 20, 40), holding("G", 1e6, 0, 0, 30), holding("", 1e6, 10, 20, 40)];
  const indexes = groupIndexes([steady, ...others], calendar(3));
  assert.deepEqual([...indexes.keys()], ["G"]);
  assert.deepEqual(rounded(indexes.get("G")!.value), [1, 1, 1]);
  // The first of them counts from the day after it closed at $8.
  assert.deepEqual([...indexes.get("G")!.stocks], [0, 1, 2]);
});

test("a stock weighs what it was worth by the share count known then", () => {
  const issued = { ...holding("G", 1, 1000, 100, 200), counts: [{ from: "2025-10-01", shares: 1 }, { from: "2026-01-02", shares: 90 }], part: 0.5 };
  const { value } = groupIndexes([issued, holding("G", 1, 500, 500, 500)], calendar(3)).get("G")!;
  // Worth 500 of 1,000 at first, then 4,500 of 5,000.
  assert.deepEqual(rounded(value), [1, 0.55, 0.55 * 1.9]);
});

test("groups come strongest first as of any day, those of fewer than three stocks left out", () => {
  const days = 200;
  const group = (name: string, stocks: number, close: (day: number) => number) =>
    Array.from({ length: stocks }, () => holding(name, 1, ...Array.from({ length: days }, (_, day) => close(day))));
  const indexes = groupIndexes([
    ...group("Up", 3, (day) => 100 + day), ...group("Flat", 3, () => 100), ...group("Thin", 2, (day) => 100 + 5 * day),
    ...group("Turned", 4, (day) => (day < 150 ? 100 + 3 * day : 550 - 9 * (day - 150))),
  ], calendar(days));
  assert.deepEqual(strongestGroups(indexes, days - 1), ["Up", "Flat", "Turned"]);
  assert.deepEqual(strongestGroups(indexes, 149), ["Turned", "Up", "Flat"]);
});

test("ranked groups have all their members, strongest first and those without a return last", () => {
  const m = (symbol: string, industry: string, score: number | null) => ({ symbol, industry, score });
  const groups = rankGroups([m("A", "Low", 0.1), m("D", "High", 0.5), m("E", "High", 0.6), m("F", "High", null), m("J", "", 1), m("H", "Thin", 5)],
    [{ name: "High", score: 0.5 }, { name: "Low", score: 0.2 }]);
  assert.deepEqual(groups.map((g) => [g.name, g.score, g.rank, g.of]), [["High", 0.5, 1, 2], ["Low", 0.2, 2, 2]]);
  assert.deepEqual(groups[0]!.members.map((x) => x.symbol), ["E", "D", "F"]);
});
