// What stands out among the adjusted earnings, told in the build's log for a human.
import assert from "node:assert/strict";
import { DatabaseSync } from "node:sqlite";
import { test } from "node:test";
import { looks, officialIn } from "../scripts/adjusted-looks.ts";
import type { AdjustedEps, AdjustedQuarter } from "../src/shared/types.ts";

const at = (end: string, now: number, before: number | null = null): AdjustedQuarter => ({ end, filed: end, now, before, filing: "", how: "" });
const ENDS = ["2026-09-30", "2026-06-30", "2026-03-31", "2025-12-31", "2025-09-30", "2025-06-30", "2025-03-31"];
/** Its quarters from the newest back, null where one is missing, and the year 2025. */
const company = (values: (number | null)[], year?: number): AdjustedEps => {
  const all = values.flatMap((v, i) => (v === null ? [] : [at(ENDS[i]!, v)]));
  return { quarters: all.slice(0, 4), older: all.slice(4), years: year === undefined ? [] : [at("2025-12-31", year)], growth: null };
};
const NAMES = ["a year smaller than three", "equal to the official", "three quarters in a row", "had some before"];
const told = (before: string[], now: Record<string, AdjustedEps>, db = new DatabaseSync(":memory:")) => {
  db.exec("CREATE TABLE IF NOT EXISTS companies (symbol TEXT, data TEXT)");
  const lines = looks(new Map(before.map((s) => [s, company([1])])), new Map(Object.entries(now)), officialIn(db)).split("\n").slice(1, 5);
  return lines.map((line, i) => { assert.ok(line.includes(NAMES[i]!)); return line.slice(line.lastIndexOf(": ") + 2); });
};

test("a year that's only its fourth quarter stands out, and one with a small loss in it doesn't", () => {
  const three = [1.3, 1.2, 1.1, null, 1.15, 1.1, 0.95];
  assert.deepEqual(told([], { COO: company(three, 1.08), WHOLE: company(three, 4.2), LOSS: company(three, 2.9) })[0], "1 (COO 2025-12-31)");
  assert.equal(told([], { FOUR: company([1.3, 1.2, 1.1, 0.9, 1.15, 1.1, 0.95], 1.08) })[0], "0", "with all four it's seen by their sum");
});

test("a figure that is the official one of the year before stands out where nothing stands beside it", () => {
  const db = new DatabaseSync(":memory:");
  db.exec("CREATE TABLE companies (symbol TEXT, data TEXT)");
  const official = (now: number) => JSON.stringify({ quarters: [{ end: "2025-09-30", eps: -1.79 }, { end: "2026-09-30", eps: now }], years: [] });
  for (const [symbol, now] of [["GCO", 0.32], ["SAME", -1.79], ["PAIR", 0.32]] as const) db.prepare("INSERT INTO companies VALUES (?, ?)").run(symbol, official(now));
  const pair = { ...company([]), quarters: [at("2026-09-30", -1.79, -1.79)] };
  assert.equal(told([], { GCO: company([-1.79]), SAME: company([-1.79]), PAIR: pair, UNKNOWN: company([-1.79]) }, db)[1], "1 (GCO 2026-09-30)");
});

test("three alike in a row, and a company that lost all it had", () => {
  assert.deepEqual(told(["KDP", "RHLD"], { RHLD: company([0.69, 0.69, 0.69, 0.1]), TWO: company([0.69, 0.69, 0.1]) }).slice(2), ["1 (RHLD 2026-09-30)", "1 (KDP)"]);
});

test("each figure that's gone or changed is told by name, but for what a new quarter or a split does by itself", () => {
  const seven = [0.65, 0.6, 0.55, 0.5, 0.62, 0.48, 0.4];
  const moved = (was: AdjustedEps, is?: AdjustedEps) =>
    looks(new Map([["LMAT", was]]), new Map(is ? [["LMAT", is]] : []), () => null).split("\n").slice(5).map((line) => line.trim());
  const none = ["companies with figures gone or changed since the last build: 0"], one = none[0]!.replace(": 0", ": 1");
  assert.deepEqual(moved(company(seven, 2.38), company(seven, 2.38)), none);
  assert.deepEqual(moved(company([0.65, null, null, null, 0.62], 2.38)), [one, "LMAT: 2026-09-30 0.65 gone, 2025-09-30 0.62 gone, year 2025-12-31 2.38 gone"]);
  assert.deepEqual(moved(company(seven, 1.08), company([null, ...seven.slice(1, 6), 0.41], 4.54)), [one, "LMAT: 2026-09-30 0.65 gone, 2025-03-31 0.4 > 0.41, year 2025-12-31 1.08 > 4.54"]);
  // A new quarter, and the oldest one out of reach.
  assert.deepEqual(moved(company([null, ...seven.slice(1)]), company(seven.slice(0, 6))), none);
  assert.deepEqual(moved(company([null, ...seven.slice(1)]), company([0.65, null, ...seven.slice(2, 6)])), [one, "LMAT: 2026-06-30 0.6 gone"]);
  // A small change beside others that stay is no split.
  assert.deepEqual(moved(company([3.97, 3.9, 3.8], 10.29), company([4.01, 3.9, 3.8], 10.34)), [one, "LMAT: 2026-09-30 3.97 > 4.01, year 2025-12-31 10.29 > 10.34"]);
  // A split, one for two.
  assert.deepEqual(moved(company(seven, 2.38), company(seven.map((v) => v / 2), 1.19)), none);
});
