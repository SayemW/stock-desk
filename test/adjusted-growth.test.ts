// Why there's no growth of the adjusted earnings over three years, counted by reason for the build's log.
import assert from "node:assert/strict";
import { test } from "node:test";
import { growthSummary } from "../scripts/adjusted-growth.ts";

test("companies without a growth are counted by reason, without the words of a release", () => {
  const one = (symbol: string, how: string, eight = false) => ({ symbol, newest: "2026-09-30", how, eight });
  assert.equal(growthSummary([
    one("SUM", "not sure: its four quarters add up to another sum", true), one("SUM2", "not sure: its four quarters add up to another sum"),
    one("OLD", "four quarters: none; 12 months to 2022-12-31: no release; year: none; 12 months to 2022-12-31: no release"),
    one("NEW", "four quarters: none; 9 months to 2026-09-30: not sure: several adjusted figures; year: none; x"),
    one("SIDE", "four quarters: none; 9 months to 2023-10-01: One side only: Adjusted EPS of Example Inc."),
    one("NONE", "four quarters: none; 12 months to 2025-12-31: no adjusted EPS in its tables (distributable earnings only)", true),
    one("LATE", "no results release of late"), one("EMPTY", ""),
  ]), [
    "Adjusted earnings without a growth over three years: 8 companies, 2 with all eight quarters", "  held back: its four quarters add up to another sum: 2, with all eight quarters 1 (SUM)",
    "  three years before: no release found: 1, with all eight quarters 0", "  newest quarters: not sure: 1, with all eight quarters 0", "  three years before: without the year before: 1, with all eight quarters 0",
    "  newest quarters: gave none: 1, with all eight quarters 1 (NONE)", "  no results release of late: 1, with all eight quarters 0", "  no reason kept: 1, with all eight quarters 0",
  ].join("\n"));
});
