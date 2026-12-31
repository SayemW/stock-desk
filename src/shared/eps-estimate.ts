// Earnings per share for companies whose filings give none that SEC's data keeps, mostly those with
// several share classes: a quarter's profit over the number of shares there were.
import { daysBetween } from "./periods.ts";
import { epsChangeFrom } from "./series.ts";
import type { Company, Period, ShareCount, YearlyReturn } from "./types.ts";
import { FEWEST } from "./usable-count.ts";

/** How far back the estimates go, in days: nine quarters, as many as are stored. */
const REACH = 780;
/** Covers the latest quarter and the one before it. */
const TWO_QUARTERS = 100;

/** The company's share counts; the latest for all days where only that is stored. A smaller one than any listed company has is a slip, from before it was split off, or of units that aren't what trades. */
export const countsOf = ({ counts, shares }: Pick<Company, "counts" | "shares">): readonly ShareCount[] =>
  (counts?.length ? counts : shares ? [{ from: "", shares }] : []).filter((c) => c.shares >= FEWEST);

/** A profit over the share count in its period's own report, which is filed after the period ends, or the latest one. */
function perShare(profit: number, end: string, counts: readonly ShareCount[]): number {
  const { shares } = counts.find((c) => c.from > end) ?? counts.at(-1)!;
  return Math.round((profit * 10_000) / shares) / 10_000;
}

const profitOf = ({ common, sales, margin }: Period) => common ?? (sales === null || margin == null ? null : (sales * margin) / 100);

function estimate(period: Period, counts: readonly ShareCount[]): number | null {
  const profit = profitOf(period);
  return profit === null ? null : perShare(profit, period.end, counts);
}

/** Estimates with the change of each from the one a year before. */
function asEstimates(periods: readonly Period[], epsOf: (p: Period) => number | null): Period[] {
  const list = periods.map((p) => {
    const one: Period = { ...p, eps: epsOf(p), epsDerived: false, epsEstimated: true };
    delete one.epsFromLoss;
    delete one.epsGiven;
    return one;
  });
  return list.map((p) => {
    const before = list.find((b) => Math.abs(daysBetween(b.end, p.end) - 365) <= 20)?.eps;
    return { ...p, ...epsChangeFrom(p.eps, before) };
  });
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
  return [...quarters.filter(isOld), ...asEstimates(quarters.filter((q) => !isOld(q)), (q) => estimate(q, counts))];
}

/**
 * The fiscal years of such a company likewise, from the profits in `annuals`, where the latest one has no filed
 * earnings per share. The counts go back over two years; the profits before that go by the first one.
 */
export function withYearEstimates(years: Period[], counts: readonly ShareCount[], annuals: readonly YearlyReturn[] = []): Period[] {
  const profits = new Map(annuals.flatMap((a) => (a.netIncome === null ? [] : [[a.end, a.netIncome] as const])));
  const latest = years.at(-1);
  if (!counts.length || !latest || latest.eps !== null || !profits.has(latest.end)) return years;
  const first = years.findIndex((y) => profits.has(y.end));
  return [...years.slice(0, first), ...asEstimates(years.slice(first), (y) => (profits.has(y.end) ? perShare(y.common ?? profits.get(y.end)!, y.end, counts) : null))];
}

/** What a company files, with estimates by its share counts for the earnings per share that are missing. */
export function estimated<T extends Pick<Company, "quarters" | "years">>(figures: T, { counts, shares, annuals }: Pick<Company, "counts" | "shares" | "annuals">): T {
  const known = countsOf({ counts, shares });
  const quarters = withEstimates(figures.quarters, known);
  if (quarters === figures.quarters) return figures;
  return { ...figures, quarters, years: withYearEstimates(figures.years, known, annuals) };
}
