// The reports over all stocks: their names, and what they take. What makes them is in report-builder.ts, which the page needn't fetch.
import { PATTERNS } from "./patterns.ts";
import { NAMES } from "./names.ts";
import { TREND_REPORTS } from "./trend-reports.ts";
import type { ReportName } from "./types.ts";

/** What a stock needs for the top ratings: the combined rating, and each of strength and earnings. */
export const TOP = { combined: 95, parts: 80 };

export const REPORTS: Record<ReportName, string> = {
  "near-buy-point": "Near a buy point",
  "breaking-out": "Breaking out today",
  "new-highs": "New highs vs prior 252 sessions",
  "volume-leaders": "Volume increases vs prior 50 sessions",
  "just-reported": "Results announced in the past week",
  expected: "Results expected within two weeks, going by last year's day",
  "top-rated": `${NAMES.combined.name} ${TOP.combined}+, ${NAMES.strength12.name} and ${NAMES.earnings.name} ${TOP.parts}+`,
  "trend-5-months": TREND_REPORTS["trend-5-months"].title,
  "trend-1-month": TREND_REPORTS["trend-1-month"].title,
};

/** Whether there is such a report: two of them only while patterns are switched on. */
export const isReport = (name: string): name is ReportName =>
  Object.hasOwn(REPORTS, name) && (PATTERNS || (name !== "near-buy-point" && name !== "breaking-out"));

/** Thinner or cheaper stocks than this are left out: their patterns say little. */
export const MIN_PRICE = 10;
export const MIN_VOLUME = 100_000;
