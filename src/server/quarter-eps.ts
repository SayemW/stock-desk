// The quarter that no report gives by itself, for a company whose number of shares has moved: its profit spread over its own shares.
import { collect, days, round, withDerivedQuarters, type Value } from "./fact-values.ts";
import type { CompanyFacts } from "./facts.ts";
import type { Split } from "../shared/types.ts";

/**
 * The year's earnings per share less those of nine months are the last quarter's only while the number of shares
 * stays the same. Tried on 627 quarters that companies do give, with 3% more or fewer shares and beyond: the
 * difference is off by 2.8% at the middle one and has the wrong sign for 39; the way below by 0.9%, and for 5.
 */
const MOVED = 0.03;
/** How far profit through shares may be from the earnings per share given for the same days: dividends on preferred shares are taken off those. */
const FITS = 0.2;
/** Or by how much money: they're in whole cents. */
const CENT = 0.006;

/** With so many more shares that may still come, two kinds of owners share one business, and which of them a report's profit is for can change from one to the next. */
const MANY = 1.25;

const period = (v: { start: string; end: string }) => `${v.start} ${v.end}`;
const byPeriod = (list: readonly Value[]) => new Map(list.map((v) => [period(v), v.val]));

/** What a report gives for the days from the start of the year on. `diluted` counts what may become shares too. */
interface Total {
  profit: number;
  basic: number;
  diluted: number;
  days: number;
}

/** The quarter between two totals; null where the shares have hardly moved. */
function between(before: Total, to: Total): number | null {
  const basic = (to.basic * to.days - before.basic * before.days) / (to.days - before.days);
  if (basic <= 0 || Math.abs(basic / before.basic - 1) <= MOVED) return null;
  const profit = to.profit - before.profit;
  // What may become shares counts beside a profit, and beside a loss only at the few whose reports say so.
  const alike = [to, before].filter((t) => t.profit > 0 === profit > 0), more = Math.max(1, ...(alike.length || profit <= 0 ? alike : [to, before]).map((t) => t.diluted / t.basic));
  return round(profit / basic / more);
}

export interface EpsTags {
  income: string[];
  basic: string[];
  diluted: string[];
}

/**
 * The quarters of `eps`: those that are a difference by their own profit and shares, where the number of shares has
 * moved. A gain worked out for a quarter with a loss is no figure, and left out. The other way round it can be
 * right: dividends on preferred shares turn a small profit into a loss per common share.
 */
export function quarterlyEps(eps: Value[], data: CompanyFacts, splits: Split[], currency: string, tags: EpsTags): Value[] {
  const quarters = withDerivedQuarters(eps);
  if (!quarters.some((q) => q.derived)) return quarters;
  // Dividing by the ratio, as for amounts per share, is the wrong way round for a count.
  const counts = (list: string[]) => byPeriod(collect(data, list, "shares", splits.map((s) => ({ ...s, ratio: 1 / s.ratio }))));
  const profits = byPeriod(collect(data, tags.income, currency, null)), basics = counts(tags.basic), diluteds = counts(tags.diluted);
  const total = (v: Value): Total | null => {
    const filed = profits.get(period(v)), basic = basics.get(period(v)) ?? 0, diluted = diluteds.get(period(v)) ?? 0;
    if (filed === undefined || basic <= 0 || diluted <= 0) return null;
    const off = Math.abs(filed / diluted - v.val);
    // Where it isn't the cents, the profit is of another kind than what the earnings per share are made of.
    const profit = off <= CENT ? filed : v.val * diluted;
    if (diluted > MANY * basic) return null;
    return off <= Math.max(CENT, FITS * Math.abs(v.val)) ? { profit, basic, diluted, days: days(v.start, v.end) + 1 } : null;
  };
  // One of the owners' figures can count others too, or not be of one kind all year: a gain by any of them leaves it open.
  const owned = tags.income.flatMap((tag) => withDerivedQuarters(collect(data, [tag], currency, null))), gains = new Set(owned.filter((v) => v.val > 0).map((v) => v.end));
  const losses = new Set(owned.filter((v) => v.val < 0 && !gains.has(v.end)).map((v) => v.end));
  const own = (q: Value): Value => {
    if (!q.derived) return q;
    for (const before of eps.filter((v) => days(v.end, q.start) === 1)) {
      const to = eps.find((v) => v.start === before.start && v.end === q.end), first = to && total(before), all = to && total(to);
      if (first && all) return { ...q, val: between(first, all) ?? q.val };
    }
    return q;
  };
  return quarters.map(own).filter((q) => !(q.derived && q.val > 0 && losses.has(q.end)));
}
