// Which earnings per share are shown: a company's adjusted ones where its releases give them for a period and for
// the same one a year before, and otherwise the official ones for both. This is the only place that decides
// it. The ratings start from the official figures, and take the year before from here (`besideYearBefore`).
import { daysBetween, onSameShares } from "./periods.ts";
import { epsChangeFrom } from "./series.ts";
import type { AdjustedQuarter, Company, Period, Trailing } from "./types.ts";

/** A release may give a period's last day as the end of its month. */
export const NEAR = 11;

type Figures = Pick<Company, "quarters" | "years"> & Pick<Partial<Company>, "trailing">;
type Row = Pick<AdjustedQuarter, "end" | "now" | "before" | "filed">;
type Growth = Pick<Trailing, "end" | "now" | "then" | "filed"> | null;
/** What is taken from a company's releases. */
export interface Releases { quarters: readonly Row[]; older: readonly Row[]; years: readonly Row[]; growth: Growth }
type Pair = Pick<NonNullable<Period["adjusted"]>, "before" | "filed"> & { now: number };

const YEAR = 365;

/**
 * Each with the figure of the year before as the company first gave it, in its release of then: so a change is between two
 * figures that both stand in the table. Only where that release hasn't been read, it's the one that the new release gives.
 * The price is a company that has sold a part since: AT&T gave its 2024 anew without DirecTV, and its 2025 is held against
 * the 2024 with it. `all` are quarters, or years, on the same shares.
 */
export function besideYearBefore<R extends Pick<AdjustedQuarter, "end" | "now" | "before">>(rows: readonly R[], all: readonly R[] = rows): R[] {
  return rows.map((r) => {
    const first = all.find((b) => Math.abs(daysBetween(b.end, r.end) - YEAR) <= NEAR);
    return first ? { ...r, before: first.now } : r;
  });
}

/** A period's figure, and the one a year before. */
function pairFor(rows: readonly Row[], end: string): Pair | null {
  const [own] = rows.filter((r) => Math.abs(daysBetween(r.end, end)) <= NEAR)
    .sort((x, y) => Math.abs(daysBetween(x.end, end)) - Math.abs(daysBetween(y.end, end)));
  return own && own.before !== null ? { now: own.now, before: own.before, filed: own.filed } : null;
}

function shownPeriod(period: Period, rows: readonly Row[]): Period {
  const pair = pairFor(rows, period.end);
  if (!pair) return period;
  const { epsEstimated, epsWorkedOut, epsFromLoss, ...rest } = period;
  return {
    ...rest, eps: pair.now,
    ...epsChangeFrom(pair.now, pair.before),
    adjusted: { before: pair.before, filed: pair.filed, eps: period.eps, epsChange: period.epsChange, ...(epsFromLoss && { epsFromLoss }), ...(epsEstimated && { epsEstimated }), ...(epsWorkedOut && { epsWorkedOut }) },
  };
}

/** The growth over three years, where the releases have it for the same four quarters. */
function shownTrailing(eps: Trailing | null, last: string | undefined, growth: Growth, filed: string | undefined): Trailing | null {
  if (!growth || !filed || !last || Math.abs(daysBetween(growth.end, last)) > NEAR) return eps;
  return { end: last, now: growth.now, then: growth.then, years: 3, official: eps, filed };
}

/** The figures as they are shown. With a past `day`, only releases that were out by then count. */
export function withAdjusted<T extends Figures>(figures: T, adjusted: Releases | null | undefined, day?: string): T {
  if (!adjusted) return figures;
  const out = (rows: readonly Row[]) => besideYearBefore(day ? rows.filter((r) => r.filed <= day) : rows);
  const quarterly = out([...adjusted.quarters, ...adjusted.older]), yearly = out(adjusted.years);
  const { quarters, trailing } = figures, last = quarters.findLast((q) => q.eps !== null)?.end;
  const { growth } = adjusted, own = growth?.filed ? [{ ...growth, filed: growth.filed }].filter((g) => !day || g.filed <= day) : quarterly;
  const [filed] = own.filter((r) => growth && Math.abs(daysBetween(r.end, growth.end)) <= NEAR).map((r) => r.filed).sort();
  return {
    ...figures,
    quarters: quarters.map((q) => shownPeriod(q, quarterly)),
    years: figures.years.map((y) => shownPeriod(y, yearly)),
    ...(trailing && { trailing: { ...trailing, eps: shownTrailing(trailing.eps, last, growth, filed) } }),
  };
}

/** A period by its official earnings. */
export function officialPeriod({ adjusted, ...period }: Period): Period {
  if (!adjusted) return period;
  const { eps, epsChange, epsFromLoss, epsEstimated, epsWorkedOut } = adjusted;
  const official: Period = { ...period, eps, epsChange, ...(epsEstimated && { epsEstimated }), ...(epsWorkedOut && { epsWorkedOut }), ...(epsFromLoss && { epsFromLoss }) };
  if (!epsFromLoss) delete official.epsFromLoss;
  return official;
}

/** The same figures with the official earnings per share only: `withAdjusted` undone. */
export function officialOnly<T extends Figures>(figures: T): T {
  const { trailing } = figures, eps = trailing?.eps;
  return {
    ...figures, quarters: figures.quarters.map(officialPeriod), years: figures.years.map(officialPeriod),
    ...(trailing && { trailing: { ...trailing, eps: eps?.official === undefined ? eps ?? null : eps.official } }),
  };
}

export const hasAdjusted = ({ quarters, years, trailing }: Figures) =>
  quarters.some((q) => q.adjusted) || years.some((y) => y.adjusted) || trailing?.eps?.official !== undefined;

/** Periods whose earnings are added up or compared: all adjusted, or else all official. */
export const alike = (periods: readonly Period[]): readonly Period[] =>
  (periods.every((p) => p.adjusted) ? periods : periods.map(officialPeriod));

/**
 * What four quarters in a row earned a share: their sum. Where the last is a fourth one as its release gave it, it's the year
 * as filed: each quarter has a number of shares of its own, so the four as given don't quite add up to it.
 */
export function earnedIn(four: readonly Period[], years: readonly Period[]): number {
  const last = four.at(-1)!, year = last.epsGiven && !last.adjusted ? years.find((y) => Math.abs(daysBetween(y.end, last.end)) <= NEAR) : undefined;
  return (year && officialPeriod(year).eps) ?? four.reduce((sum, q) => sum + q.eps!, 0);
}

/** What a period's earnings are compared with: the year before's of the same kind; null where there is none. */
export function yearBeforeEps(period: Period, before: Period | undefined): number | null {
  if (period.adjusted) return period.adjusted.before;
  const official = before && officialPeriod(before);
  // A filed figure and an estimate aren't for comparing.
  return official && official.epsEstimated === period.epsEstimated && onSameShares(official, period) ? official.eps : null;
}

/** Whether a period's earnings aren't as filed, nor adjusted. */
export const isEstimate = (p: Pick<Period, "epsEstimated" | "epsWorkedOut">) => !!(p.epsEstimated || p.epsWorkedOut);

/** Whether what is taken from the latest quarters rests on earnings that aren't filed: the last change, or four quarters' sum. */
export const restsOnEstimates = (quarters: readonly Period[]) => !!quarters.at(-1)?.epsEstimated || quarters.slice(-4).some((q) => q.epsWorkedOut);

/** Whether a period's earnings are marked as adjusted. Where the company adjusts nothing, both are the same. */
export const isMarked = ({ eps, epsChange, adjusted }: Period) =>
  adjusted !== undefined && (eps !== adjusted.eps || (epsChange !== null && adjusted.epsChange !== null && Math.abs(epsChange - adjusted.epsChange) > 0.05));
