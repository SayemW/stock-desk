// The quarter that no report gives by itself: the year less the nine months before, each over its own number of shares.
import { collect, days, round, withDerivedQuarters, type Value } from "./fact-values.ts";
import { credible, sharesSince, type CompanyFacts, type Fact } from "./facts.ts";
import type { Split } from "../shared/types.ts";

/** A count in thousands or millions beside one that isn't: so many times apart, but for what the number of shares can change by in some months. */
const UNITS = [1e3, 1e6], CHANGE = 5;

/** What to take a count by so that it's in the same unit as another one. */
function toUnitOf(other: number, count: number): number {
  const apart = other / count, isAbout = (x: number) => apart > x / CHANGE && apart < x * CHANGE;
  return UNITS.flatMap((x) => [x, 1 / x]).find(isAbout) ?? 1;
}

/**
 * The average numbers of shares for a year and for its first part: both under one name, as another can be of a small
 * class of shares alone (Amcor), and the part's as it stood when the year was filed. Some give one of the two in thousands or millions.
 */
function bothCounts(lists: readonly (readonly Fact[])[], year: Value, part: Value, splits: readonly Split[]): [all: number, first: number] | null {
  for (const list of lists) {
    const of = (v: Value) => list.filter((f) => f.start === v.start && f.end === v.end && f.val > 0).sort((a, b) => a.filed.localeCompare(b.filed));
    const latest = of(year).at(-1), parts = of(part), before = latest && (parts.findLast((f) => f.filed <= latest.filed) ?? parts[0]);
    if (!before) continue;
    // A count filed before a split is on the old shares.
    const [all, first] = [latest, before].map((f) => f.val * sharesSince(splits, f.filed)) as [number, number];
    return [all, first * toUnitOf(all, first)];
  }
  return null;
}

/**
 * Earnings per share times the average number of shares is what was earned, as the reports themselves have it. That of
 * the year less that of nine months is spread over the shares of the last quarter, whose number follows from the two
 * averages in the same way. With as many shares all year it's the plain difference, and so it is where a report gives no
 * number. Held against 3,800 quarters that companies do give: 92% are within two cents, and 88% by the difference alone.
 */
function overOwnShares(eps: Value[], data: CompanyFacts, splits: Split[], sharesTags: string[]): Value[] {
  const lists = credible(data, sharesTags, "shares");
  return withDerivedQuarters(eps).map((q) => {
    if (!q.derived) return q;
    for (const before of eps.filter((v) => days(v.end, q.start) === 1)) {
      const to = eps.find((v) => v.start === before.start && v.end === q.end), counts = to && bothCounts(lists, to, before, splits);
      if (!counts) continue;
      const [all, first] = counts;
      const shareDays = all * (days(to.start, to.end) + 1), daysBefore = first * (days(before.start, before.end) + 1), own = shareDays - daysBefore;
      if (own > 0) return { ...q, val: round(((to.val * all - before.val * first) * (days(q.start, q.end) + 1)) / own) };
    }
    return q;
  });
}

/** The quarters with a loss by the owners' profit as filed: by at least one of the names it has, and with a gain by none. */
function lossesIn(data: CompanyFacts, currency: string, tags: readonly string[]): Set<string> {
  const owned = tags.flatMap((tag) => withDerivedQuarters(collect(data, [tag], currency, null))), gains = new Set(owned.filter((v) => v.val > 0).map((v) => v.end));
  return new Set(owned.filter((v) => v.val < 0 && !gains.has(v.end)).map((v) => v.end));
}

/**
 * The quarters of `eps`, those that no report gives worked out. Where our sum comes to a gain and the company had a loss,
 * the sum is wrong and there is none. What a company filed always stands. A loss a share beside a small profit can be
 * right: dividends on preferred shares are taken off first.
 */
export function quarterlyEps(eps: Value[], data: CompanyFacts, splits: Split[], currency: string, tags: { income: string[]; shares: string[] }): Value[] {
  const losses = lossesIn(data, currency, tags.income);
  return overOwnShares(eps, data, splits, tags.shares).filter((q) => !(q.derived && q.val > 0 && losses.has(q.end)));
}
