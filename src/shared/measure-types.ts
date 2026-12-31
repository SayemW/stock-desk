// What a stock can be measured by. The ratings block, the company header, screening and the table's
import type { Before } from "./full-day.ts";
// columns all read these, so that a number is worked out in one place and called one thing.

export const GROUPS = {
  ratings: "Ratings",
  earnings: "Earnings",
  sales: "Sales",
  industry: "Industry",
  shares: "Shares and funds",
  price: "Price and volume",
  margins: "Margins and ratios",
  general: "General",
} as const;

export type GroupId = keyof typeof GROUPS;
export type PeriodUnit = "d" | "w" | "m";

export interface Measure {
  id: string;
  group: GroupId;
  name: string;
  /** For a column heading or a tight line. */
  short: string;
  /** A grade is a letter, one of `letters`; a flag is yes or no; a date is YYYY-MM-DD; text can't be screened on. */
  kind: "number" | "grade" | "flag" | "date" | "text";
  unit?: "%" | "$" | "x" | "shares";
  /** The letters a grade can be, best first. */
  letters?: string[];
  /** Set where the measure takes a period, and can be in a screen more than once. */
  period?: { units: PeriodUnit[]; n: number; unit: PeriodUnit };
  /** What it takes besides closes and the company's figures: the stock's full days, with volume, high and low; a share count that no split since can have changed; or all stocks' prices. */
  needs?: "days" | "shares" | "all";
}

/** One rule of a screen. Which of the limits apply follows the measure's kind. */
export interface Rule {
  measure: string;
  /** The period, for a measure that takes one. */
  n?: number;
  unit?: PeriodUnit;
  /** Numbers. Either or both, inclusive. */
  min?: number;
  max?: number;
  /** Grades to let through. */
  grades?: string[];
  /** Flags, and whether a stock has to be in `of` or must not be. */
  is?: boolean;
  /** For the measure "in": "list:12", "flags:any", "flags:3", "report:new-highs" or "screen:screen-17…". */
  of?: string;
  /** Dates, inclusive. */
  from?: string;
  to?: string;
}

/** Null where it can't be worked out; a stock without a value fails any rule on it. */
export type Value = number | string | boolean | null;

export interface Snapshot {
  /** The latest trading day among the prices. */
  asOf: string | null;
  /** When these were last worked out, as an ISO time. */
  updated: string | null;
}

/** GET /api/values/SYMBOL, and POST /api/values {symbols, ids} as `rows`. */
export interface StockValues extends Snapshot {
  symbol: string;
  name: string;
  values: Record<string, Value>;
}

/**
 * A column, or an id to ask values for, is a measure's id, or "id:n:unit" for a measure with a
 * period (as "changeOver:3:w"); values come back under the same string.
 */
/** Where a value rests on a company's adjusted earnings, the one by the official figures stands under this. */
export const officialKey = (key: string) => `official:${key}`;
/** True under this where a change is from a loss; not there otherwise. */
export const lossKey = (key: string) => `loss:${key}`;
/** True under this where a figure is of the last fiscal year, as the company gives none by the quarter; not there otherwise. */
export const yearKey = (key: string) => `year:${key}`;
/** The key of the value that is shown, for it or for its official one. */
export const shownKey = (key: string) => key.replace(/^official:/, "");

/**
 * POST /api/screen {rules, columns}. Beside the ids asked for, `values` has `epsEstimated` where earnings per share
 * are estimates, and what is official (`officialKey`) where a value is by adjusted ones.
 */
export interface ScreenResult extends Snapshot {
  /** Stocks looked at. */
  total: number;
  /** How many are left after each rule, in the rules' order. */
  after: number[];
  /** How many of all the stocks looked at have a value for each rule: with hardly any, it says nothing. */
  known: number[];
  rows: { symbol: string; name: string; values: Record<string, Value> }[];
  /** Of how many stocks, where the prices of many aren't there yet. */
  expected?: number;
  /** For each rule, how many of the stocks looked at have only their closes so far and no value; left out where there are none with only closes. */
  waiting?: number[];
}

/** Per-symbol dates matter when a stored result includes stocks from different sessions. `before`: for today's figures, once the day is over. */
export type TableValues = Snapshot & {
  rows: (ScreenResult["rows"][number] & { priceDay: string; partial: boolean; before: Before | null; /** Its volume, highs and lows are still on their way. */ closesOnly?: true })[];
};
