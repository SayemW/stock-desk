// Earnings per share for companies whose filings give none that SEC's data keeps, mostly those with
// several share classes: a quarter's profit over the number of shares there were.
import { daysBetween } from "./periods.ts";
import { percentChange } from "./series.ts";
import type { Company, Period, ShareCount } from "./types.ts";

/** How far back the estimates go, in days: nine quarters, as many as are stored. */
const REACH = 780;
/** Covers the latest quarter and the one before it. */
const TWO_QUARTERS = 100;

/** The company's share counts; the latest for all days where only that is stored. */
export const countsOf = ({ counts, shares }: Pick<Company, "counts" | "shares">): readonly ShareCount[] =>
  (counts?.length ? counts : shares ? [{ from: "", shares }] : []);

/** The quarter's profit over the count in its own report, which is filed after it ends, or the latest one. */
function estimate({ sales, margin, end }: Period, counts: readonly ShareCount[]): number | null {
  if (sales === null || margin == null) return null;
  const { shares } = counts.find((c) => c.from > end) ?? counts.at(-1)!;
  return Math.round((sales * margin * 100) / shares) / 10_000;
}

/**
 * The quarters as they are where the company files earnings per share: a single quarter without them,
 * such as a fourth one that can't be worked out from the year, stays blank. Where the latest two with
 * a profit have none, all recent ones become estimates, also those that were filed: the two aren't
 * close enough to be compared with each other.
 */
export function withEstimates(quarters: Period[], counts: readonly ShareCount[]): Period[] {
  if (!counts.length) return quarters;
  const latest = quarters.findLast((q) => estimate(q, counts) !== null);
  if (!latest || quarters.some((q) => q.eps !== null && daysBetween(q.end, latest.end) <= TWO_QUARTERS)) return quarters;
  const isOld = (q: Period) => daysBetween(q.end, latest.end) > REACH;
  const recent = quarters.filter((q) => !isOld(q)).map((q) => ({ ...q, eps: estimate(q, counts), epsDerived: false, epsEstimated: true as const }));
  const changed = recent.map((q) => {
    const before = recent.find((p) => Math.abs(daysBetween(p.end, q.end) - 365) <= 20)?.eps;
    return { ...q, epsChange: q.eps !== null && before != null && before > 0 ? percentChange(q.eps, before) : null };
  });
  return [...quarters.filter(isOld), ...changed];
}

/** The company with its share counts put to that use. */
export const estimated = (company: Company): Company => ({ ...company, quarters: withEstimates(company.quarters, countsOf(company)) });
