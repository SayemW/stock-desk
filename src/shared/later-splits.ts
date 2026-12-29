// A company's stored figures are on the shares of the day they were worked out. Prices follow a split at once.
// Until the figures are worked out anew, this puts them on today's shares.
import type { ShortFigures } from "./older-figures.ts";
import { daysAfter, daysBetween } from "./periods.ts";
import type { Company, Period, Split, Trailing } from "./types.ts";

/** A split may be known only some days after it. */
const HEARD = 30;
/** One that was found by the jump of the price can be listed some days off from it later. */
const SAME_SPLIT = 7;

/** Those of `splits` that aren't among the `known` ones. */
export const withoutKnown = <T extends Pick<Split, "date">>(splits: readonly T[], known: readonly Pick<Split, "date">[]): T[] =>
  splits.filter(({ date }) => !known.some((k) => Math.abs(daysBetween(k.date, date)) <= SAME_SPLIT));

/** What figures were worked out from: the day of the latest results, "" for none, and the splits known then. */
export interface Basis { announced: string; splits: Split[] }

/** Reads it from what the figures were read after, as `companies.ts` writes it; null where it isn't there. */
export function basisOf(filed: string): Basis | null {
  const [, announced, splits] = /^\d+ \S* (\S*) (\[.*\])/.exec(filed) ?? [];
  return splits === undefined ? null : { announced: announced ?? "", splits: JSON.parse(splits) as Split[] };
}

/**
 * How many of today's shares one share of the stored figures has become; 1 for nearly every stock. `asOf` is the day
 * they were worked out. An older split that isn't among the known ones isn't news, but one the source left out then.
 * Results that came out after a split may be on the new shares already, so there it is left to the next reading.
 */
export function newShares({ announced, splits: known }: Basis, asOf: string, splits: readonly Split[]): number {
  const newest = known.reduce((day, { date }) => (date > day ? date : day), "");
  return splits
    .filter(({ date }) => date > daysAfter(asOf, -HEARD) && date > announced && (!newest || daysBetween(newest, date) > SAME_SPLIT))
    .reduce((product, { ratio }) => product * ratio, 1);
}

const perShare = <T extends number | null>(eps: T, ratio: number) => (eps === null ? eps : Number((eps / ratio).toFixed(4))) as T;

const periodOn = (period: Period, ratio: number): Period => ({ ...period, eps: perShare(period.eps, ratio) });
const sumsOn = (sums: Trailing | null, ratio: number) => sums && { ...sums, now: perShare(sums.now, ratio), then: perShare(sums.then, ratio) };
const growthOn = (growth: NonNullable<Company["trailing"]>, ratio: number) => ({ ...growth, eps: sumsOn(growth.eps, ratio) });

/** The stored figures on today's shares: earnings per share and share counts. Changes in percent stay as they are. */
export function companyOnShares(company: Company, ratio: number): Company {
  if (ratio === 1) return company;
  const { quarters, years, trailing, trailing5, shares, counts } = company, count = (n: number) => Math.round(n * ratio);
  return {
    ...company, quarters: quarters.map((q) => periodOn(q, ratio)), years: years.map((y) => periodOn(y, ratio)),
    ...(trailing && { trailing: growthOn(trailing, ratio) }), ...(trailing5 && { trailing5: growthOn(trailing5, ratio) }),
    shares: shares && count(shares), ...(counts && { counts: counts.map((c) => ({ ...c, shares: count(c.shares) })) }),
  };
}

export function olderOnShares(older: ShortFigures, ratio: number): ShortFigures {
  const on = (periods: ShortFigures["quarters"]) => ({ ...periods, eps: periods.eps.map((eps) => perShare(eps, ratio)) });
  return ratio === 1 ? older : { ...older, quarters: on(older.quarters), years: on(older.years) };
}
