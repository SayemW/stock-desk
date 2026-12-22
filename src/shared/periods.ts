// How old a company's periods are, and which of them hold figures.
import type { Period } from "./types.ts";

const DAY = 86_400_000;

export const daysBetween = (from: string, to: string) => (Date.parse(to) - Date.parse(from)) / DAY;

/** Within `days` before `today`, and not after it: a date in the future is a slip in the data. */
export function isRecent(end: string, today: number, days: number): boolean {
  const age = (today - Date.parse(end)) / DAY;
  return age >= 0 && age <= days;
}

/** False for the empty places some filings leave. */
export const hasFigures = (p: Period) => p.eps !== null || p.sales !== null;
