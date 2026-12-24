// The quarter that no report gives by itself: the year less the nine months before, each over its own number of shares.
import { collect, days, round, withDerivedQuarters, type Value } from "./fact-values.ts";
import type { CompanyFacts } from "./facts.ts";
import type { Split } from "../shared/types.ts";

const period = (v: { start: string; end: string }) => `${v.start} ${v.end}`;

/**
 * Earnings per share times the average number of shares is what was earned, as the reports themselves have it. That of
 * the year less that of nine months is spread over the shares of the last quarter, whose number follows from the two
 * averages in the same way. With as many shares all year it's the plain difference, and so it is where a report gives no
 * number. Held against 3,800 quarters that companies do give: 92% are within two cents, and 88% by the difference alone.
 */
export function quarterlyEps(eps: Value[], data: CompanyFacts, splits: Split[], sharesTags: string[]): Value[] {
  // Dividing by the ratio, as for amounts per share, is the wrong way round for a count.
  const counts = new Map(collect(data, sharesTags, "shares", splits.map((s) => ({ ...s, ratio: 1 / s.ratio }))).map((v) => [period(v), v.val]));
  return withDerivedQuarters(eps).map((q) => {
    if (!q.derived) return q;
    for (const before of eps.filter((v) => days(v.end, q.start) === 1)) {
      const to = eps.find((v) => v.start === before.start && v.end === q.end), all = to && counts.get(period(to)), first = counts.get(period(before));
      if (!all || !first) continue;
      const shareDays = all * (days(to.start, to.end) + 1), daysBefore = first * (days(before.start, before.end) + 1), own = shareDays - daysBefore;
      if (own > 0) return { ...q, val: round(((to.val * all - before.val * first) * (days(q.start, q.end) + 1)) / own) };
    }
    return q;
  });
}
