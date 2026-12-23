// A company's sales: which line of its reports they are depends on the kind of company.
import { collect, type Value } from "./fact-values.ts";
import type { CompanyFacts } from "./facts.ts";

/** Tags in order of preference: for each period the first that has it wins. */
export const SALES_TAGS = [
  "us-gaap:Revenues",
  "us-gaap:RevenueFromContractWithCustomerExcludingAssessedTax",
  "us-gaap:RevenueFromContractWithCustomerIncludingAssessedTax",
  "us-gaap:RegulatedAndUnregulatedOperatingRevenue",
  "us-gaap:SalesRevenueNet",
  "us-gaap:SalesRevenueGoodsNet",
  "us-gaap:RevenuesNetOfInterestExpense",
  "ifrs-full:Revenue",
];
/** All that some give: utilities, landlords, investment banks, and funds that lend to companies. Others have rent too, on the side. */
const OWN_LINE_TAGS = [
  "us-gaap:RegulatedOperatingRevenue",
  "us-gaap:OperatingLeaseLeaseIncome",
  "us-gaap:InvestmentBankingRevenue",
  "us-gaap:GrossInvestmentIncomeOperating",
];
/** What the whole company spends, by the lines that tell it. */
const COST_TAGS = ["CostsAndExpenses", "OperatingExpenses", "NoninterestExpense", "InterestExpense", "InterestExpenseOperating"].map((tag) => `us-gaap:${tag}`);
/** Costs above this many times a line, over all periods that have both, say that it's only a part of what comes in. */
const COSTS_AT_MOST = 2;

/** Lines that can be of the whole company or, beside another, of a small part of it. */
const PARTS = [...SALES_TAGS.slice(0, 3), "us-gaap:OperatingLeaseLeaseIncome"];
/** A line that is mostly below this part of another one is of a part of the company. Losses on hedges are in the total, but take less, and not always. */
const SMALL_PART = 0.25;
/** In so many periods at least: a single figure far too large, filed by mistake, says nothing about the line beside it. */
const SEVERAL = 3;

const periodOf = (v: Value) => `${v.start} ${v.end}`;
const byPeriod = (list: readonly Value[]) => new Map(list.map((v) => [periodOf(v), v]));

/** `first`, and of `others` the periods that it lacks. */
function filledIn(first: readonly Value[], others: readonly Value[]): Value[] {
  const there = byPeriod(first);
  return [...first, ...others.filter((v) => !there.has(periodOf(v)))];
}

/**
 * What a bank or another lender takes in: interest less what it pays for it, and all else. Large ones
 * give the total too, and it's the same; with many the only line that says "revenue" is their fees.
 * Null for a company that doesn't report this way.
 */
function lenderSales(data: CompanyFacts, currency: string): Value[] | null {
  const of = (...tags: string[]) => collect(data, tags, currency, null);
  const other = byPeriod(of("us-gaap:NoninterestIncome"));
  const sums = of("us-gaap:InterestIncomeExpenseNet", "us-gaap:InterestRevenueExpenseNet").flatMap((v) => {
    const more = other.get(periodOf(v));
    return more ? [{ ...v, val: v.val + more.val }] : [];
  });
  if (!sums.length) return null;
  // Its own total only where that is the same: a fourth quarter worked out from two kinds would be neither.
  const total = of("us-gaap:RevenuesNetOfInterestExpense");
  return isSame(total, sums) ? filledIn(total, sums) : sums;
}

/** Whether two lines are the same figure under two names: in each period that has both. */
function isSame(a: readonly Value[], b: readonly Value[]): boolean {
  const other = byPeriod(b), both = a.flatMap((v) => (other.has(periodOf(v)) ? [[v.val, other.get(periodOf(v))!.val] as const] : []));
  return both.length > 0 && both.every(([x, y]) => Math.abs(x - y) <= 0.02 * Math.abs(y));
}

/** The periods in which a line is small beside another one, if that's most of those that have both; else none. */
function smallBeside(line: readonly Value[], other: ReadonlyMap<string, Value>): Value[] {
  const both = line.filter((v) => (other.get(periodOf(v))?.val ?? 0) > 0), small = both.filter((v) => Math.abs(v.val) < SMALL_PART * other.get(periodOf(v))!.val);
  return small.length > both.length / 2 ? small : [];
}

/** The end of the first period from which on a line is mostly small beside another one, if that lasts; else undefined. */
function smallSince(line: readonly Value[], other: ReadonlyMap<string, Value>): string | undefined {
  const small = smallBeside(line, other), since = small.map((v) => v.end).sort()[0];
  const after = line.filter((v) => since !== undefined && v.end >= since);
  return small.length >= SEVERAL && small.length > after.length / 2 ? since : undefined;
}

/** A line without what is only of a part of the company: from the first period on in which it's small beside another one. */
function whole(line: readonly Value[], others: readonly ReadonlyMap<string, Value>[]): Value[] {
  const since = others.map((other) => smallSince(line, other)).filter((end) => end !== undefined).sort()[0];
  return since === undefined ? [...line] : line.filter((v) => v.end < since);
}

/** Whether a line is large enough beside each of the company's costs to be all that it takes in. */
function coversCosts(line: readonly Value[], costs: readonly (readonly Value[])[]): boolean {
  return costs.every((cost) => {
    const other = byPeriod(cost), both = line.filter((v) => other.has(periodOf(v)));
    const spent = both.reduce((sum, v) => sum + other.get(periodOf(v))!.val, 0);
    return spent <= COSTS_AT_MOST * both.reduce((sum, v) => sum + v.val, 0);
  });
}

const latest = (list: readonly Value[]) => list.reduce((day, v) => (v.end > day ? v.end : day), "");

/**
 * Lines of the usual names, or where those have ended or never were, the company's own. The two are
 * never mixed within a year: a fourth quarter worked out from both would be neither.
 */
function usualSales(data: CompanyFacts, currency: string, lines: readonly Value[][]): Value[] {
  const of = (tag: string) => collect(data, [tag], currency, null), costs = COST_TAGS.map(of);
  const usual = lines.reduce(filledIn, []), own = OWN_LINE_TAGS.map(of).find((line) => latest(line) > latest(usual) && coversCosts(line, costs));
  if (!own) return usual;
  const first = own.map((v) => v.start).sort()[0]!;
  return [...usual.filter((v) => v.end < first), ...own];
}

/** Whether a line still goes on: it has a period that ended within a year of the last one with a profit or loss. */
function goesOn(line: readonly Value[], data: CompanyFacts, currency: string): boolean {
  const profit = latest(collect(data, ["us-gaap:NetIncomeLoss", "us-gaap:ProfitLoss"], currency, null));
  return Date.parse(profit || "1970-01-01") - Date.parse(latest(line)) < 366 * 86_400_000;
}

export function salesOf(data: CompanyFacts, currency: string): Value[] {
  const line = (tag: string) => collect(data, [tag], currency, null), parts = new Map(PARTS.map((tag) => [tag, byPeriod(line(tag))]));
  const lines = SALES_TAGS.map((tag) => (parts.has(tag) ? whole(line(tag), [...parts.values()]) : line(tag)));
  const usual = usualSales(data, currency, lines), lender = lenderSales(data, currency);
  // One that reported this way long ago is judged by what it gives now.
  if (!lender || latest(lender) < latest(usual) || !goesOn(lender, data, currency)) return usual;
  // A company with a small bank or finance arm is no lender. A single large figure of long ago doesn't say so.
  if (latest(usual) === latest(lender) && smallBeside(lender, byPeriod(usual)).length) return usual;
  // Earlier years only from a line that means the same: a jump between two kinds of sales is no growth.
  return lines.filter((list) => isSame(list, lender)).reduce(filledIn, lender);
}
