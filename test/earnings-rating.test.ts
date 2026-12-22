import assert from "node:assert/strict";
import { test } from "node:test";
import { earningsGrowth, earningsScores } from "../src/shared/earnings-rating.ts";
import type { Company, Period } from "../src/shared/types.ts";

const p = (end: string, eps: number | null) => ({ end, eps }) as Period;
const ends = ["2025-03-31", "2025-06-30", "2025-09-30", "2025-12-31", "2026-03-31", "2026-06-30", "2026-09-30"];
const company = (symbol: string, quarters: number[], years: number[] = []) =>
  ({
    symbol,
    quarters: ends.map((end, i) => p(end, quarters[i]!)),
    years: years.map((eps, i) => p(`${2026 - years.length + i}-12-31`, eps)),
  }) as Company;

test("two quarters on a year before and three years a year, defined after a loss too", () => {
  const g = earningsGrowth(company("A", [1, -1, 1, 1, 1, 1, 2], [1, 2, 3, 8]), "2026-12-22");
  assert.ok(typeof g !== "string");
  assert.deepEqual([g.latest, g.before, g.years, g.losing], [1, 2, 1, false]);
});

test("steady growth ranks above a shrinking loss, and the unrated say why", () => {
  const { scores, unrated } = earningsScores([
    company("STEADY", [1, 1, 1, 1, 1.1, 1.15, 1.15], [3, 3.5, 4, 4.5]),
    company("LOSING", [-4, -4, -4, -4, -1, -1, -1]),
    company("FALLING", [2, 2, 2, 2, 1, 1, 1], [8, 8, 7, 5]),
    { symbol: "YEARLY", quarters: [], years: [p("2025-12-31", 1)] } as unknown as Company,
    { symbol: "OLD", quarters: [p("2025-03-31", 1)], years: [] } as unknown as Company,
  ], "2026-12-22");
  assert.ok(scores.get("STEADY")! > scores.get("LOSING")!);
  assert.ok(scores.get("LOSING")! <= 0.5);
  assert.deepEqual([...unrated.keys()], ["YEARLY", "OLD"]);
});

test("the quarter before is enough to rate on", () => {
  const nothingToCompare = company("Z", [1, 0, 1, 1, 1, 1, 1]);
  nothingToCompare.quarters = [p("2025-06-30", 1), p("2025-09-30", 0), p("2026-06-30", 2), p("2026-09-30", 1)];
  const g = earningsGrowth(nothingToCompare, "2026-12-22");
  assert.ok(typeof g !== "string");
  assert.deepEqual([g.latest, g.before], [null, 1]);
});

test("with no three-year rate a company stands low on it, so two strong quarters don't lead", () => {
  const short = company("SHORT", [1, 1, 1, 1, 3, 3, 3]);
  const long = company("LONG", [1, 1, 1, 1, 3, 3, 3], [1, 2, 4, 8]);
  const slow = company("SLOW", [1, 1, 1, 1, 1.1, 1.1, 1.1], [8, 8.2, 8.4, 8.6]);
  const { scores } = earningsScores([short, long, slow], "2026-12-22");
  assert.ok(scores.get("LONG")! > scores.get("SHORT")!);
});
