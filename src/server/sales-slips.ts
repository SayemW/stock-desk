// Slips in the sales a company filed that show by themselves: a year that can't be, beside its own quarters.
import { credible, type CompanyFacts, type Fact } from "./facts.ts";
import { days, isYear, round, withDerivedQuarters, type Value } from "./fact-values.ts";

/** Another value so many times the quarters is no correction: it was written in the wrong unit. */
const FAR = 500;
/** A year's first and last quarter may begin or end a few days beside it. */
const BESIDE = 7;

const within = (v: Value, year: Value) => days(year.start, v.start) >= -BESIDE && days(v.end, year.end) >= -BESIDE;

/** The year's quarters from its first on, each beginning where the one before ends: some companies' data has those of two calendars. */
function inOrder(year: Value, quarters: readonly Value[]): Value[] {
  const found: Value[] = [];
  for (let end = year.start; ; end = found.at(-1)!.end) {
    const next = quarters.find((q) => Math.abs(days(end, q.start)) <= BESIDE && within(q, year));
    if (!next) return found;
    found.push(next);
  }
}

/**
 * A year with less than its first three quarters: another value filed for it, where that is as new. Where the larger
 * one is older, the year was filed anew without a business that was sold or split off, and where there's none, nothing
 * tells what is right. Then it stands as filed, but no fourth quarter is worked out from it: its quarters may still
 * have that business. Not where it's just one of its quarters again.
 */
function mended(year: Value, first: readonly number[], lists: readonly Fact[][]): Value {
  const least = first.reduce((sum, val) => sum + val, 0);
  const filed = lists.map((list) => list.filter((f) => f.start === year.start && f.end === year.end).sort((a, b) => a.filed.localeCompare(b.filed)));
  const since = first.includes(year.val) ? "" : filed.flat().filter((f) => round(f.val) === year.val).map((f) => f.filed).sort().at(-1) ?? "";
  const newer = filed.flatMap((list) => list.filter((f) => f.val >= least && f.val < FAR * least && f.filed >= since).slice(-1))[0];
  return newer ? { ...year, val: round(newer.val) } : { ...year, apart: true };
}

/** The sales with such years put right, for a company that has no negative ones as a bank can. */
export function withoutSlips(sales: readonly Value[], data: CompanyFacts, tags: readonly string[], currency: string): Value[] {
  const lists = credible(data, tags, currency), quarters = withDerivedQuarters(sales.filter((v) => !isYear(v)));
  return sales.map((v) => {
    const first = isYear(v) ? inOrder(v, quarters).slice(0, 3).map((q) => q.val) : [];
    return first.length < 3 || first.some((val) => val <= 0) || v.val >= first.reduce((sum, val) => sum + val, 0) ? v : mended(v, first, lists);
  });
}
