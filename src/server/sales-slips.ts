// Slips in the sales a company filed that show by themselves: a year that can't be, beside its own quarters.
import { credible, type CompanyFacts, type Fact } from "./facts.ts";
import { collect, days, isYear, round, withDerivedQuarters, type Value } from "./fact-values.ts";

/** Quarters filed in thousands beside a year in dollars: so many times too small, as one quarter can be a good part more than a fourth. */
const THOUSAND = [500, 2000] as const;
/** Below this, in the company's own money, a year's sales may well grow or shrink a hundredfold. */
const LEAST = 1_000_000;
/** A year's first and last quarter may begin or end a few days beside it. */
const BESIDE = 7;

const within = (v: Value, year: Value) => days(year.start, v.start) >= -BESIDE && days(v.end, year.end) >= -BESIDE;
const isThousandfold = (much: number, little: number) => little > 0 && much >= THOUSAND[0] * little && much <= THOUSAND[1] * little;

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
 * A year with less than its first three quarters: another value filed for it, where that is as new. Where
 * the larger one is older, the year was filed anew without a business that was sold or split off: then it's
 * right, but its quarters still have that business. Not where it's just one of its quarters again. With no
 * larger one at all, it stands where the reports of two years give it, as a fourth quarter can be negative or a
 * business be gone from the year alone; else nothing tells what is right.
 */
function mended(year: Value, first: readonly number[], lists: readonly Fact[][]): Value[] {
  const least = first.reduce((sum, val) => sum + val, 0);
  const filed = lists.map((list) => list.filter((f) => f.start === year.start && f.end === year.end).sort((a, b) => a.filed.localeCompare(b.filed)));
  const since = first.includes(year.val) ? "" : filed.flat().filter((f) => round(f.val) === year.val).map((f) => f.filed).sort().at(-1) ?? "";
  const larger = filed.map((list) => list.filter((f) => f.val >= least && f.val < THOUSAND[0] * least)), newer = larger.flatMap((list) => list.filter((f) => f.filed >= since).slice(-1))[0];
  if (newer) return [{ ...year, val: round(newer.val) }];
  const years = new Set(filed.flat().filter((f) => round(f.val) === year.val && !first.includes(year.val) && !/^10-Q/.test(f.form ?? "")).map((f) => f.filed.slice(0, 4)));
  return larger.flat().length || years.size > 1 ? [{ ...year, apart: true }] : [];
}

const GOODS = ["CostOfRevenue", "CostOfGoodsAndServicesSold", "CostOfGoodsSold"].map((tag) => `us-gaap:${tag}`);

/**
 * Whether a year's first three quarters, as filed, are a good part of it and not more: then it's right, whatever
 * stands beside it. Not where what was sold cost far more: then the quarters are of a small part too.
 */
function isBorneOut(year: Value, quarters: readonly Value[], goods: readonly Value[]): boolean {
  const own = inOrder(year, quarters), sum = own.slice(0, 3).reduce((all, q) => all + q.val, 0);
  return own.length >= 3 && sum <= year.val && sum >= year.val / 3 && !goods.some((cost) => cost.start === year.start && cost.end === year.end && cost.val > 10 * year.val);
}

/** Whether a year is a slip by the ones on both sides, which agree: a small part of both, or some thousand times both. A new medicine's one good year isn't. */
function isAlone(year: Value, years: readonly Value[], isRight: () => boolean): boolean {
  const near = (end: string, start: string) => Math.abs(days(end, start)) <= BESIDE + 1;
  const before = years.find((v) => near(v.end, year.start))?.val ?? 0, after = years.find((v) => near(year.end, v.start))?.val ?? 0;
  const [little, much] = [Math.min(before, after), Math.max(before, after)];
  if (little < LEAST || year.val <= 0 || isRight()) return false;
  return (much < 3 * little && year.val < little / 50) || (much < 10 * little && year.val > THOUSAND[0] * much);
}

/**
 * The sales without what can't be, for a company that has no negative ones as a bank can: quarters a thousand times too small for their year, and those after the last such year, and a year too small for its quarters.
 */
export function withoutSlips(sales: readonly Value[], data: CompanyFacts, tags: readonly string[], currency: string): Value[] {
  const lists = credible(data, tags, currency), parts = sales.filter((v) => !isYear(v)), quarters = withDerivedQuarters([...parts]);
  const goods = collect(data, GOODS, currency, null), years = sales.filter(isYear);
  const own = new Map(years.map((year) => [year, inOrder(year, quarters)]));
  const small = years.filter((year) => own.get(year)!.length >= 3 && isThousandfold(year.val, 4 * Math.max(...own.get(year)!.map((q) => q.val))));
  const last = years.toSorted((a, b) => a.end.localeCompare(b.end)).at(-1);
  const isAfter = (v: Value) => !!last && small.includes(last) && v.start > last.end && isThousandfold(last.val / days(last.start, last.end), v.val / days(v.start, v.end));
  const right = years.flatMap((year) => {
    const first = own.get(year)!.slice(0, 3).map((q) => q.val);
    return first.length < 3 || first.some((val) => val <= 0) || year.val >= first.reduce((sum, val) => sum + val, 0) ? [year] : mended(year, first, lists);
  });
  // By its neighbours only once those are right themselves.
  return [...parts.filter((v) => !small.some((year) => within(v, year)) && !isAfter(v)), ...right.filter((v) => !isAlone(v, right, () => isBorneOut(v, quarters, goods)))];
}
