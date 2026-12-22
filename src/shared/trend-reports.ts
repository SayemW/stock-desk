// The two trend reports. Each is a screen that comes with the app: the averages in order and rising, the
// price near its high and well off its low, and a strong RS Rating.
import type { Rule } from "./measure-types.ts";

export type TrendReport = "trend-5-months" | "trend-1-month";

const TREND: Rule[] = [
  { measure: "longAverages", is: true },
  { measure: "vsAverage", n: 150, unit: "d", min: 0 },
  { measure: "aboveLow", min: 30 },
  { measure: "offHigh", min: -25 },
  { measure: "strength12", min: 70 },
];

export const TREND_REPORTS: Record<TrendReport, { title: string; rules: Rule[] }> = {
  "trend-5-months": {
    title: "In a rising trend for 5 months or more",
    rules: [...TREND, { measure: "vsAverage", n: 50, unit: "d", min: 0 }, { measure: "average200Rising", min: 5 }],
  },
  "trend-1-month": {
    title: "In a rising trend for 1 to 3 months",
    rules: [...TREND, { measure: "average200Rising", min: 1, max: 3 }, { measure: "avgVolume", min: 100_000 }],
  },
};

export const isTrend = (name: string): name is TrendReport => Object.hasOwn(TREND_REPORTS, name);
