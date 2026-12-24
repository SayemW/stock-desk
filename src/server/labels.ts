// Which labels of a company's reports are its sales: one short list in a fixed order, the same for every company, and no guess by how large a figure is.
import { collect, days, type Value } from "./fact-values.ts";
import type { CompanyFacts } from "./facts.ts";

/**
 * A total that covers the whole company comes before a line that can be a part of it. The order is that of EdgarTools
 * (MIT, `Financials.get_revenue` in edgar/financials.py); secfsdstools (Apache 2.0, `is_standardize.py`) has the same first five for ordinary companies.
 */
export const SALES_LABELS = [
  // The total as such. Insurers and most landlords give it too.
  "us-gaap:Revenues",
  // The total of funds that lend to companies: interest, dividends and fees.
  "us-gaap:GrossInvestmentIncomeOperating",
  // The total of banks and brokers, less the interest they pay.
  "us-gaap:RevenuesNetOfInterestExpense",
  // The total of utilities. What customers pay under contracts is a part of it.
  "us-gaap:RegulatedAndUnregulatedOperatingRevenue",
  "us-gaap:RegulatedOperatingRevenue",
  // The total of most companies until the rules of 2018, and since then what customers pay under contracts.
  "us-gaap:SalesRevenueNet",
  "us-gaap:RevenueFromContractWithCustomerExcludingAssessedTax",
  "us-gaap:RevenueFromContractWithCustomerIncludingAssessedTax",
  "us-gaap:SalesRevenueGoodsNet",
  // Rent, for landlords that give no total. Others have it on the side.
  "us-gaap:OperatingLeaseLeaseIncome",
  // Companies from abroad.
  "ifrs-full:Revenue",
  "ifrs-full:RevenueFromContractsWithCustomers",
  "ifrs-full:RevenueAndOperatingIncome",
];

/** The mark of a bank's income statement, as EdgarTools has it. There, what customers pay under contracts is one line of fees. */
const BANK = "us-gaap:NoninterestIncome", INTEREST = ["us-gaap:InterestIncomeExpenseNet", "us-gaap:InterestRevenueExpenseNet"];
const BANK_LABELS = ["us-gaap:Revenues", "us-gaap:RevenuesNetOfInterestExpense"];

const period = (v: Value) => `${v.start} ${v.end}`;

/** Interest less what is paid for it, and all else: what a bank takes in where it gives no total. */
function bankSums(of: (tags: string[]) => Value[]): Value[] {
  const other = new Map(of([BANK]).map((v) => [period(v), v.val]));
  return of(INTEREST).flatMap((v) => (other.has(period(v)) ? [{ ...v, val: v.val + other.get(period(v))! }] : []));
}

/** A company is judged by what it uses now: over the last three years, with all quarters and years in them. */
const LATELY = 3 * 366;

const latest = (lines: readonly (readonly Value[])[]) => lines.flat().reduce((day, v) => (v.end > day ? v.end : day), "");
/** How many of a line's periods are lately. */
const uses = (line: readonly Value[], last: string) => line.filter((v) => v.val !== 0 && days(v.end, last) <= LATELY).length;

/** One label for a company all through: the one that has the most of its latest periods, and of several the first on the list. The others only where it has none. */
function byOwnLabel(lines: readonly Value[][], last: string): Value[] {
  const most = Math.max(...lines.map((line) => uses(line, last))), own = lines.find((line) => uses(line, last) === most)!;
  const found = new Map<string, Value>();
  for (const v of [own, ...lines].flat()) if (!found.has(period(v))) found.set(period(v), v);
  return [...found.values()];
}

export function salesByLabel(data: CompanyFacts, currency: string): Value[] {
  const of = (tags: string[]) => collect(data, tags, currency, null), sums = bankSums(of), lines = SALES_LABELS.map((tag) => of([tag]));
  const last = latest([sums, ...lines]);
  // One that was a bank long ago is none now.
  return byOwnLabel(uses(sums, last) ? [...BANK_LABELS.map((tag) => of([tag])), sums] : lines, last);
}

/** The profit of the company's owners, for margins and the return on equity. Some give only that for common shares. Where there's no such line at all, the whole profit, with what belongs to others in it. */
export const OWNERS_PROFIT = ["us-gaap:NetIncomeLoss", "us-gaap:NetIncomeLossAvailableToCommonStockholdersBasic", "us-gaap:ProfitLoss", "ifrs-full:ProfitLossAttributableToOwnersOfParent", "ifrs-full:ProfitLoss"];
/** The profit for common shares, after dividends on preferred ones: for earnings per share that we work out ourselves. */
export const COMMON_PROFIT = ["us-gaap:NetIncomeLossAvailableToCommonStockholdersDiluted", "us-gaap:NetIncomeLossAvailableToCommonStockholdersBasic", ...OWNERS_PROFIT.filter((tag) => !tag.includes("CommonStockholders"))];
