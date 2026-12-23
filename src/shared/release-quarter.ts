// The newest quarter as the company's own release has it, until SEC's data has it from the filing.
import { daysAfter, daysBetween, hasFigures } from "./periods.ts";
import type { Found, YearBefore } from "./release-figures.ts";
import { epsChangeFrom, percentChange } from "./series.ts";
import { NEAR } from "./shown-eps.ts";
import type { Company, Period } from "./types.ts";

/** Stored beside a company's figures: the quarter, and the growth over some years up to it. */
export interface Released extends Pick<Company, "trailing" | "trailing5"> {
  /** The day the release was filed. */
  filed: string;
  quarter: Period;
}

/** The profit that a quarter's margin is of, in whole dollars. */
export const profitOf = ({ sales, margin }: Pick<Period, "sales" | "margin">): number | null =>
  (sales === null || margin == null ? null : Math.round((sales * margin) / 100));

const QUARTER = 91, LEEWAY = 25;

/** Where a quarter that ends on `end` belongs: after the last one, or in its place if that has no figures. Null where it isn't the next. */
function placeOf(quarters: readonly Period[], end: string): number | null {
  const last = quarters.at(-1);
  if (!last) return null;
  const since = daysBetween(last.end, end);
  if (Math.abs(since) <= NEAR) return hasFigures(last) ? null : quarters.length - 1;
  return Math.abs(since - QUARTER) <= LEEWAY ? quarters.length : null;
}

/** The quarter a year before `end`, if a release about the next quarter can be checked by it: with both sales and earnings as filed. */
export function checkedBy(quarters: readonly Period[], end: string): { before: Period; known: YearBefore } | null {
  const before = placeOf(quarters, end) === null ? undefined : quarters.find((q) => Math.abs(daysBetween(q.end, end) - 365) <= 20);
  if (!before || before.sales === null || before.eps === null || before.epsEstimated) return null;
  return { before, known: { end, figures: { sales: before.sales, profit: profitOf(before), eps: before.eps }, derived: before.epsDerived } };
}

/** Sales given more roughly than this part of themselves wouldn't give the change to a tenth of a percent or so. */
const ROUGH = 0.005;

/**
 * The quarter from what its release says, beside the one a year before. Only with both sales and earnings, each to
 * the usual exactness: a quarter with one of them would take the other's place in ratings from the quarter before.
 */
export function quarterFrom({ end, sales, profit, eps, steps }: Found, { before, known }: NonNullable<ReturnType<typeof checkedBy>>, announced: string): Period | null {
  if (sales === null || eps === null || sales <= 0 || steps.sales! > ROUGH * sales || steps.eps! > 0.01) return null;
  const day = end ?? known.end;
  return {
    start: daysAfter(before.end, 365 - QUARTER + 1), end: day, eps, sales, ...epsChangeFrom(eps, before.eps),
    salesChange: before.sales! > 0 ? percentChange(sales, before.sales!) : null, margin: profit === null ? null : (100 * profit) / sales,
    epsDerived: false, salesDerived: false, announced, fromRelease: true,
  };
}

type Figures = Pick<Company, "quarters"> & Pick<Partial<Company>, "trailing" | "trailing5">;

/** The figures with that quarter, for as long as the filing's aren't there. With a past `day`, only if the release was out. */
export function withReleased<T extends Figures>(figures: T, released: Released | null, day?: string): T {
  const at = !released || (day && released.filed > day) ? null : placeOf(figures.quarters, released!.quarter.end);
  if (at === null) return figures;
  const { quarter, trailing, trailing5 } = released!;
  return { ...figures, quarters: [...figures.quarters.slice(0, at), quarter], ...(figures.trailing && { trailing }), ...(figures.trailing5 && { trailing5 }) };
}
