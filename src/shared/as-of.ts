// What was known at the end of a past day. Where that isn't certain it errs late: a figure that is
// missing for some weeks is better than one shown before it was out.
import { daysBetween, hasFigures } from "./periods.ts";
import type { AnnualFigures, Company, History, Period, ShareCount, Trailing } from "./types.ts";

/** By this long after a period's end its report is out, even where no day for it is known. */
const SURELY_OUT = 200;
/**
 * A report filed sooner than this after a period's end may be a late or amended one about the period
 * before, so it isn't taken to be out before then. US companies have 40 or 45 days for a quarter.
 */
export const REPORT_TIME = 45;
/**
 * The stored announcement is the first one after a period's end. Sooner than this it is mostly about a
 * single charge or a first estimate, as ABBV's are, and the results come weeks later.
 */
export const RESULTS_TIME = 12;

const later = (day: string, days: number) => new Date(Date.parse(day) + days * 86_400_000).toISOString().slice(0, 10);

/** The day each period's figures were out, by the period's end. `periods` and `counts` are oldest first. */
export function daysOut(periods: readonly Period[], counts: readonly ShareCount[] = []): Map<string, string> {
  const result = new Map<string, string>();
  let before = "", last = "";
  for (const { end, announced } of periods) {
    const surely = later(end, SURELY_OUT), soonest = later(end, REPORT_TIME);
    // The announcement of the period before isn't this one's. `before` may be a guess, and too late to compare with.
    const results = announced && announced !== last && daysBetween(end, announced) >= RESULTS_TIME ? announced : null;
    last = announced ?? last;
    // Nor is a report that came with an earlier period's figures.
    const report = counts.find(({ from }) => from > end && from > before)?.from;
    // Really that late, if the counts reach back to before the period's end; else reports in between may be missing.
    const isKnown = report !== undefined && (report <= surely || counts[0]!.from <= end);
    before = results ?? (isKnown ? (report < soonest ? soonest : report) : surely);
    result.set(end, before);
  }
  return result;
}

/** The prices up to and with that day. They stay on today's share count, as all prices here. */
export function historyOn(history: History, day: string): History {
  return {
    ...history,
    bars: history.bars.filter((b) => b.time <= day),
    ...(history.dividends && { dividends: history.dividends.filter((d) => d.date <= day) }),
  };
}

const NO_ANNUAL: AnnualFigures = {
  netIncome: null, grossProfit: null, operatingIncome: null, equity: null, operatingCashFlow: null, longTermDebt: null,
};

/** Growth over some years is only stored up to the latest quarter, so it holds only while that is the same. */
function growthOn(stored: Company["trailing"], quarters: readonly Period[]): Company["trailing"] {
  const still = (key: "eps" | "sales"): Trailing | null => (stored?.[key]?.end === quarters.findLast((q) => q[key] !== null)?.end ? stored![key] : null);
  return stored && { eps: still("eps"), sales: still("sales") };
}

/**
 * The company with only the figures that were out by that day. A figure corrected since is the
 * corrected one: the first version isn't stored. Its share count is SEC's of then, or null.
 */
export function companyOn(company: Company, day: string): Company {
  const { counts = [], annuals } = company;
  const quarterDays = daysOut(company.quarters, counts);
  // A year is out with its last quarter, where that is stored.
  const yearDays = new Map([...daysOut(company.years, counts), ...quarterDays]);
  const isOut = (days: ReadonlyMap<string, string>, end: string) => (days.get(end) ?? later(end, SURELY_OUT)) <= day;
  const quarters = company.quarters.filter((q) => isOut(quarterDays, q.end));
  const years = company.years.filter((y) => isOut(yearDays, y.end));
  const known = counts.filter((c) => c.from <= day);
  return {
    ...company,
    quarters,
    years,
    trailing: growthOn(company.trailing, quarters),
    trailing5: growthOn(company.trailing5, quarters),
    annuals: annuals?.filter((a) => isOut(yearDays, a.end)),
    // They are of the latest year with figures.
    annual: years.findLast(hasFigures)?.end === company.years.findLast(hasFigures)?.end ? company.annual : NO_ANNUAL,
    counts: known,
    shares: known.at(-1)?.shares ?? null,
  };
}

/** The latest day a company announced results, if that was by then. */
export const announcedBy = (announced: string | null | undefined, day: string): string | null =>
  (announced && daysBetween(announced, day) >= 0 ? announced : null);
