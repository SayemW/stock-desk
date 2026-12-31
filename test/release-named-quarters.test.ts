// Columns named "Q1 2025" or "YTD 2024" instead of by a day: which of them is the one asked for.
import assert from "node:assert/strict";
import { test } from "node:test";
import { releaseEps } from "../src/shared/release-eps.ts";
import { mayEndOn } from "../src/shared/release-periods.ts";

const table = (...rows: string[]) => `<table>${rows.map((row) => `<tr>${row.split("|").map((text) => `<td>${text}</td>`).join("")}</tr>`).join("")}</table>`;
const NONE = { now: null, before: null };

test("the quarter before isn't taken for having the official figure by chance", () => {
  const html = table("|Q1 2025|Q4 2024|Q1 2024", "Diluted loss per share|(0.14)|(0.24)|(0.37)", "Adjusted diluted EPS|(0.10)|0.12|(0.26)");
  // SEC's figure is with a business that was sold, and the release's is without it.
  const one = (now: number) => releaseEps(html, { end: "2025-03-31", official: { now, before: -0.4 }, number: 1 });
  assert.deepEqual([one(-0.24).adjusted, one(-0.24).how], [NONE, "not sure: its official EPS is not the one in SEC data"]);
  assert.deepEqual(one(-0.14).adjusted, { now: -0.1, before: -0.26 });
});

test("nor is the year before, when the company has restated the year since", () => {
  const year = (y: string, official: string, adjusted: string) => table(`|3Q${y}|4Q${y}|YTD 20${y}`, `Reported earnings per share|0.10|0.15|${official}`, `Operating earnings (non-GAAP) per share|0.20|0.25|${adjusted}`);
  const one = (now: number) => releaseEps(year("24", "2.44", "2.77") + year("23", "2.33", "1.95"), { end: "2024-12-31", official: { now, before: null }, number: 4, months: 12 });
  assert.deepEqual(one(2.33).adjusted, NONE);
  assert.deepEqual(one(2.44).adjusted, { now: 2.77, before: 1.95 });
});

test("a fiscal year goes by the year it ends in, or by the one before if it ends early in one", () => {
  const may = (end: string, number: number, year: number, months?: number) => mayEndOn({ year, number: null }, { end, number, months });
  assert.deepEqual([may("2026-01-31", 4, 2025), may("2026-01-31", 4, 2024), may("2025-10-31", 3, 2025), may("2025-10-31", 3, 2026)], [true, false, true, true]);
  assert.deepEqual([may("2026-06-30", 4, 2026), may("2026-06-30", 4, 2025), may("2025-12-31", 4, 2024, 12)], [true, false, false]);
  assert.ok(mayEndOn({ year: 2020, number: 2 }, { end: "2026-06-30", number: null }), "where the quarter's number is in doubt, all may be");
});
