// How old a company's periods are, and which of them hold figures.
import { yearlyRate } from "./formulas.ts";
import type { Company, Period } from "./types.ts";

const DAY = 86_400_000;

export const daysBetween = (from: string, to: string) => (Date.parse(to) - Date.parse(from)) / DAY;

export const daysAfter = (day: string, days: number) => new Date(Date.parse(day) + days * DAY).toISOString().slice(0, 10);

/** Within `days` before `today`, and not after it: a date in the future is a slip in the data. */
export function isRecent(end: string, today: number, days: number): boolean {
  const age = (today - Date.parse(end)) / DAY;
  return age >= 0 && age <= days;
}

/**
 * A sum of amounts as it's meant: four quarters of -0.12, 0.04, 0.03 and 0.05 come to 0, but a computer's
 * numbers leave a trace of them, above 0 or below, and what is divided by that has no end.
 */
export const settled = (sum: number) => (Math.abs(sum) < 1e-9 ? 0 : sum);

/** False for the empty places some filings leave. */
export const hasFigures = (p: Period) => p.eps !== null || p.sales !== null;

/** Whether two earnings per share can be compared: neither is from before a split that may be in the other. */
export const onSameShares = (a: Pick<Period, "beforeSplit">, b: Pick<Period, "beforeSplit">) => a.beforeSplit === b.beforeSplit;

/** The figures a yearly growth is worked out from. */
export type Grown = Pick<Company, "quarters" | "years" | "trailing" | "trailing5">;

/**
 * Growth a year over 3 or 5 years, as a share: the latest four quarters against the same four then,
 * or fiscal years where the quarters don't allow it. For 3 years, 2 will do where that's all there is.
 * Null from a loss.
 */
export function growthOver(company: Grown, key: "eps" | "sales", span: 3 | 5, today: number): number | null {
  const four = (span === 5 ? company.trailing5 : company.trailing)?.[key];
  if (four && isRecent(four.end, today, 200)) return settled(four.then) > 0 ? yearlyRate(four.then, settled(four.now), four.years) : null;
  const years = company.years.filter((y) => y[key] !== null), last = years.at(-1), isOnOthers = (y: Period) => key === "eps" && !onSameShares(y, last!);
  if (!last || !isRecent(last.end, today, 550)) return null;
  for (const back of span === 5 ? [5] : [3, 2]) {
    const found = years.find((y) => Math.abs(daysBetween(y.end, last.end) - back * 365.25) <= 40), then = found?.[key];
    if (found && then != null) return then > 0 && !isOnOthers(found) ? yearlyRate(then, last[key]!, back) : null;
  }
  return null;
}
