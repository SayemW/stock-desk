// A company's sales: which line of its reports they are depends on the kind of company.
import { collect, type Value } from "./fact-values.ts";
import type { CompanyFacts } from "./facts.ts";
import { onOneScale } from "./sales-scale.ts";
import { withoutSlips } from "./sales-slips.ts";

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
  "ifrs-full:RevenueFromContractsWithCustomers",
  "ifrs-full:RevenueAndOperatingIncome",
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
const USUAL_PARTS = [...SALES_TAGS.slice(0, 3), ...SALES_TAGS.slice(-4)], RENT = "us-gaap:OperatingLeaseLeaseIncome";
/** A line that is mostly below this part of another one is of a part of the company. Losses on hedges are in the total, but take less, and not always. */
const SMALL_PART = 0.25;
/** One figure can be a slip of the pen, and the same slip can stand for a quarter and for the months up to its end. */
const SLIPS = 3;
/** A line whose figures elsewhere are within so many times these has no slip in them: a year is about four quarters, and companies grow. */
const LIKE = 10;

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

/** Whether a line is as large in some of its other periods as in those of `some`. */
function isUsual(line: ReadonlyMap<string, Value>, some: readonly Value[]): boolean {
  const seen = new Set(some.map(periodOf)), others = [...line.values()].filter((v) => !seen.has(periodOf(v)));
  return some.length > 0 && some.every((v) => { const { val } = line.get(periodOf(v))!; return others.some((o) => o.val > val / LIKE && o.val < val * LIKE); });
}

/**
 * A line without what is only of a part of the company: from the first period on in which it's small beside
 * another one. The other has to be there for most of the time since, and once or twice only if it's as large in others.
 */
function whole(line: readonly Value[], others: readonly ReadonlyMap<string, Value>[]): Value[] {
  const since = others.flatMap((other) => {
    const small = smallBeside(line, other), first = small.map((v) => v.end).sort()[0];
    return first !== undefined && (small.length >= SLIPS || isUsual(other, small)) && small.length > line.filter((v) => v.end >= first).length / 2 ? [first] : [];
  }).sort()[0];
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
function usualSales(data: CompanyFacts, currency: string, lines: readonly Value[][], costs: readonly Value[][]): Value[] {
  const of = (tag: string) => collect(data, [tag], currency, null);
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
  const scaled = onOneScale(SALES_TAGS.map((tag) => collect(data, [tag], currency, null)), data, currency);
  const line = (tag: string) => scaled[SALES_TAGS.indexOf(tag)] ?? collect(data, [tag], currency, null), costs = COST_TAGS.map(line), rent = line(RENT);
  // Rent on the side says nothing about how large the other lines have to be.
  const parts = [...USUAL_PARTS.map(line), ...(coversCosts(rent, costs) ? [rent] : [])].map(byPeriod);
  const lines = SALES_TAGS.map((tag) => (USUAL_PARTS.includes(tag) ? whole(line(tag), parts) : line(tag)));
  const usual = withoutSlips(usualSales(data, currency, lines, costs), data, SALES_TAGS, currency), lender = lenderSales(data, currency);
  // One that reported this way long ago is judged by what it gives now.
  if (!lender || latest(lender) < latest(usual) || !goesOn(lender, data, currency)) return usual;
  // A company with a small bank or finance arm is no lender. A single large figure of long ago doesn't say so.
  if (latest(usual) === latest(lender) && smallBeside(lender, byPeriod(usual)).length) return usual;
  // Earlier years only from a line that means the same: a jump between two kinds of sales is no growth.
  return lines.filter((list) => isSame(list, lender)).reduce(filledIn, lender);
}
