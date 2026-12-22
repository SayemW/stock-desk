// Turns SEC "company facts" into quarters and years of earnings per share and sales.
import { epsChangeFrom, percentChange } from "../shared/series.ts";
import { credible, currencySince, filed, sharesSince, type CompanyFacts, type Fact } from "./facts.ts";
import type { AnnualFigures, Financials, Period, Split, Trailing, YearlyReturn } from "../shared/types.ts";

/** A yearly or quarterly report in SEC's filing index. */
export interface Report {
  form: string;
  accn: string;
  /** The end of the period it covers, and the day it was filed. */
  end: string;
  filed: string;
}

/** Tags in order of preference: for each period the first that has it wins. */
const EPS_TAGS = [
  "us-gaap:EarningsPerShareDiluted",
  "us-gaap:EarningsPerShareBasicAndDiluted",
  "us-gaap:EarningsPerShareBasic",
  "us-gaap:NetIncomeLossNetOfTaxPerOutstandingLimitedPartnershipUnitDiluted",
  "ifrs-full:DilutedEarningsLossPerShare",
  "ifrs-full:BasicAndDilutedEarningsLossPerShare",
];
const DILUTED_TAGS = EPS_TAGS.slice(0, 2);
/** The same figure for a company with no discontinued business, and all that many of them give. */
const CONTINUING_TAGS = ["us-gaap:IncomeLossFromContinuingOperationsPerDilutedShare"];
const SALES_TAGS = [
  "us-gaap:Revenues",
  "us-gaap:RevenueFromContractWithCustomerExcludingAssessedTax",
  "us-gaap:RevenueFromContractWithCustomerIncludingAssessedTax",
  "us-gaap:RegulatedAndUnregulatedOperatingRevenue",
  "us-gaap:SalesRevenueNet",
  "us-gaap:SalesRevenueGoodsNet",
  "us-gaap:RevenuesNetOfInterestExpense",
  "ifrs-full:Revenue",
];

interface Value {
  start: string;
  end: string;
  val: number;
  derived: boolean;
}

const DAY = 86_400_000;
const round = (x: number) => Math.round(x * 10_000) / 10_000;
const days = (from: string, to: string) => (Date.parse(to) - Date.parse(from)) / DAY;
// A quarter is 12 to 16 weeks for companies on 4-4-4 week calendars; a year is 52 or 53 weeks.
const isQuarter = (v: Value) => days(v.start, v.end) >= 75 && days(v.start, v.end) <= 120;
const isYear = (v: Value) => days(v.start, v.end) >= 350 && days(v.start, v.end) <= 380;

/** One value per period, the latest filed (so restatements win), on today's share count. */
function collect(data: CompanyFacts, tags: string[], unit: string, splits: Split[] | null): Value[] {
  const periods = new Map<string, Value>();
  for (const facts of credible(data, tags, unit)) {
    const latest = new Map<string, Fact>();
    for (const f of facts) {
      if (!f.start) continue;
      const key = `${f.start} ${f.end}`;
      const seen = latest.get(key);
      if (!seen || f.filed >= seen.filed) latest.set(key, f);
    }
    for (const [key, f] of latest) {
      if (periods.has(key)) continue;
      // Per-share values filed before a split are on the old share count.
      const factor = sharesSince(splits ?? [], f.filed);
      periods.set(key, { start: f.start!, end: f.end, val: round(f.val / factor), derived: false });
    }
  }
  return [...periods.values()];
}

/** Profit for common shares, and the average number of shares it's spread over. */
const COMMON_INCOME_TAGS = [
  "us-gaap:NetIncomeLossAvailableToCommonStockholdersDiluted",
  "us-gaap:NetIncomeLossAvailableToCommonStockholdersBasic",
  "us-gaap:NetIncomeLoss",
  "ifrs-full:ProfitLossAttributableToOwnersOfParent",
];
const AVERAGE_SHARES_TAGS = [
  "us-gaap:WeightedAverageNumberOfDilutedSharesOutstanding",
  "us-gaap:WeightedAverageNumberOfShareOutstandingBasicAndDiluted",
  "us-gaap:WeightedAverageNumberOfSharesOutstandingBasic",
  "ifrs-full:AdjustedWeightedAverageShares",
  "ifrs-full:WeightedAverageShares",
];

/**
 * Earnings per share worked out for a company that gives none, or has stopped: for the periods after
 * the last one it gave.
 */
function workedOut(data: CompanyFacts, splits: Split[], given: readonly Value[]): Value[] {
  const last = given.reduce((day, v) => (v.end > day ? v.end : day), "");
  const later = (v: Value) => v.end > last;
  const income = collect(data, COMMON_INCOME_TAGS, "USD", null).filter(later);
  // Dividing by the ratio, as for amounts per share, is the wrong way round for a count.
  const shares = new Map(collect(data, AVERAGE_SHARES_TAGS, "shares", splits.map((s) => ({ ...s, ratio: 1 / s.ratio })))
    .filter((v) => v.val > 0).map((v) => [`${v.start} ${v.end}`, v.val]));
  return income.flatMap((v) => {
    const count = shares.get(`${v.start} ${v.end}`);
    return count ? [{ ...v, val: round(v.val / count) }] : [];
  });
}

/**
 * Earnings per share, with continuing operations' where nothing else is given. Not within a year of
 * a period for which the two differ: a business was discontinued then, and a quarter worked out from
 * a total of one kind and a total of the other would be wrong.
 */
function earnings(data: CompanyFacts, splits: Split[]): Value[] {
  const usual = collect(data, EPS_TAGS, "USD/shares", splits);
  const continuing = collect(data, CONTINUING_TAGS, "USD/shares", splits);
  const key = (v: Value) => `${v.start} ${v.end}`;
  const total = new Map(collect(data, DILUTED_TAGS, "USD/shares", splits).map((v) => [key(v), v.val]));
  const differ = continuing.filter((v) => (total.get(key(v)) ?? v.val) !== v.val);
  const given = new Set(usual.map(key));
  const usable = continuing.filter((v) => !given.has(key(v)) && !differ.some((d) => Math.abs(days(d.end, v.end)) <= 380));
  const reported = [...usual, ...usable];
  return [...reported, ...workedOut(data, splits, reported)];
}

/** Adds the quarters that only show as the difference of two running totals from the same start. */
function withDerivedQuarters(values: Value[]): Value[] {
  const quarters = new Map(values.filter(isQuarter).map((v) => [v.end, v]));
  const byStart = Map.groupBy(values, (v) => v.start);
  for (const totals of byStart.values()) {
    totals.sort((a, b) => a.end.localeCompare(b.end));
    for (let i = 1; i < totals.length; i++) {
      const before = totals[i - 1]!;
      const after = totals[i]!;
      const next = new Date(Date.parse(before.end) + DAY).toISOString().slice(0, 10);
      const quarter = { start: next, end: after.end, val: round(after.val - before.val), derived: true };
      if (isQuarter(quarter) && !quarters.has(after.end)) quarters.set(after.end, quarter);
    }
  }
  return [...quarters.values()];
}

/** The entry ending about a year before `end`. */
function yearBefore<T extends { end: string }>(list: T[], end: string): T | undefined {
  return list.find((v) => Math.abs(days(v.end, end) - 365) <= 20);
}

function change(now: number | undefined, before: number | undefined): number | null {
  // From nothing a percentage says nothing true.
  if (now === undefined || before === undefined || before <= 0) return null;
  return percentChange(now, before);
}

const marginOf = (income: Value | undefined, sales: Value | undefined) =>
  income && sales && sales.val > 0 ? (100 * income.val) / sales.val : null;

function periods(eps: Value[], sales: Value[], income: Value[]): Period[] {
  const ends = [...new Set([...eps, ...sales].map((v) => v.end))].sort();
  /** The period's value of one figure, and the one a year before. */
  const figure = (list: Value[], end: string) => {
    const found = list.find((v) => v.end === end);
    return { found, val: found?.val ?? null, before: yearBefore(list, end)?.val, derived: found?.derived ?? false };
  };
  return ends.map((end) => {
    const e = figure(eps, end);
    const s = figure(sales, end);
    return {
      start: (e.found ?? s.found)!.start,
      end,
      eps: e.val,
      sales: s.val,
      ...epsChangeFrom(e.val, e.before),
      salesChange: change(s.found?.val, s.before),
      margin: marginOf(income.find((v) => v.end === end), s.found),
      epsDerived: e.derived,
      salesDerived: s.derived,
      announced: null,
    };
  });
}

/** Every fact of both, the newer company's after the older's. */
function merged(older: CompanyFacts, newer: CompanyFacts): CompanyFacts {
  const facts: NonNullable<CompanyFacts["facts"]> = {};
  for (const data of [older, newer]) {
    for (const [taxonomy, tags] of Object.entries(data.facts ?? {})) {
      for (const [tag, { units }] of Object.entries(tags)) {
        const into = ((facts[taxonomy] ??= {})[tag] ??= { units: {} });
        for (const [unit, list] of Object.entries(units)) into.units[unit] = (into.units[unit] ?? []).concat(list);
      }
    }
  }
  return { facts };
}

/** `data` with what `other` holds from the reports with these numbers. */
export function withReports(data: CompanyFacts, other: CompanyFacts, accns: ReadonlySet<string>): CompanyFacts {
  return merged(data, only(other, (f) => accns.has(f.accn ?? "")));
}

/** Whether the two report the same figures for the same periods, as one company under two numbers does. */
function agree(older: CompanyFacts, newer: CompanyFacts): boolean {
  const same = new Set<string>();
  let equal = 0;
  let different = 0;
  const byPeriod = (list: Fact[]) => new Map(list.map((f) => [`${f.start} ${f.end}`, f]));
  const compare = (tag: string, unit: string) => {
    const before = byPeriod(filed(older, tag, unit));
    for (const [period, { end, val }] of byPeriod(filed(newer, tag, unit))) {
      const value = before.get(period)?.val;
      if (value === undefined || (value === 0 && val === 0)) continue;
      if (value === val) {
        equal++;
        same.add(end);
      } else different++;
    }
  };
  for (const tag of [...EPS_TAGS, ...SALES_TAGS, "us-gaap:Assets"]) {
    const [taxonomy, name] = tag.split(":") as [string, string];
    for (const unit of Object.keys(newer.facts?.[taxonomy]?.[name]?.units ?? {})) compare(tag, unit);
  }
  return same.size >= 2 && different <= equal / 4;
}

/**
 * One company's facts under two SEC numbers, as when a new holding company takes over. Null unless
 * the two report the same figures, other than zero, for periods ending on at least two days, and
 * seldom different ones: a name alone doesn't make them one company. Only what the old company
 * reports for periods up to `succeeded` is taken: it may go on reporting on its own.
 */
export function joinFacts(former: CompanyFacts, newer: CompanyFacts, succeeded: string): CompanyFacts | null {
  const older = only(former, (f) => f.end <= succeeded);
  return agree(older, newer) ? merged(older, newer) : null;
}

function only(data: CompanyFacts, wanted: (f: Fact) => boolean): CompanyFacts {
  const facts: NonNullable<CompanyFacts["facts"]> = {};
  for (const [taxonomy, tags] of Object.entries(data.facts ?? {})) {
    for (const [tag, { units }] of Object.entries(tags)) {
      (facts[taxonomy] ??= {})[tag] = {
        units: Object.fromEntries(Object.entries(units).map(([unit, list]) => [unit, list.filter(wanted)])),
      };
    }
  }
  return { facts };
}

/** Reports in the index from which the facts hold nothing at all. */
export function missingReports(data: CompanyFacts, reports: Report[]): Report[] {
  const held = new Set<string>();
  for (const tags of Object.values(data.facts ?? {})) {
    for (const { units } of Object.values(tags)) for (const list of Object.values(units)) for (const f of list) held.add(f.accn ?? "");
  }
  // With no facts at all the company doesn't file them this way: nothing in particular is missing.
  return held.size === 0 ? [] : reports.filter((r) => !held.has(r.accn));
}

/** An empty period where a report is missing, so that the gap shows. */
function withGaps(list: Period[], ends: string[]): Period[] {
  for (const end of ends) {
    // Only within the figures shown or after them, and only if no other filing gave the period.
    if (!list[0] || end < list[0].end || list.some((p) => Math.abs(days(p.end, end)) <= 20)) continue;
    list.push({
      start: "", end, eps: null, sales: null, epsChange: null, salesChange: null,
      epsDerived: false, salesDerived: false, announced: null,
    });
  }
  return list.sort((a, b) => a.end.localeCompare(b.end));
}

/** Days after a period's end: few companies have its results sooner than this. */
const TOO_SOON = 12;
/** An announcement after this may be about the next period; used where the report's own day isn't known. */
const REPORT_DUE = 75;
/** An announcement after this is about the next period. */
const NEXT_RESULTS = 100;

/**
 * The day a period's results were announced: the first announcement after its end. One within days
 * of the end is often about a single charge or a first estimate, so then it's the last one up to
 * the day of the report, which is the same one for those that really are that quick.
 */
function resultsDay(end: string, announcements: readonly string[], reports: readonly Report[]): string | null {
  const after = announcements.filter((a) => a > end && days(end, a) <= NEXT_RESULTS);
  const first = after[0];
  if (!first || days(end, first) >= TOO_SOON) return first ?? null;
  const filed = reports.filter((r) => Math.abs(days(r.end, end)) <= 10).map((r) => r.filed).sort()[0];
  return after.findLast((a) => (filed ? a <= filed : days(end, a) <= REPORT_DUE)) ?? first;
}

/** Days after which a year's figures aren't the latest any more, with the time to file the next. */
const OUT_OF_DATE = 550;

/** `announcements` are the days of results announcements, oldest first. */
export function financials(
  data: CompanyFacts,
  splits: Split[],
  announcements: string[] = [],
  reports: Report[] = [],
): Financials {
  const eps = earnings(data, splits);
  const sales = collect(data, SALES_TAGS, "USD", null);
  const income = collect(data, ANNUAL.netIncome, "USD", null);
  const quarters = periods(withDerivedQuarters(eps), withDerivedQuarters(sales), withDerivedQuarters(income));
  const years = periods(eps.filter(isYear), sales.filter(isYear), income.filter(isYear));
  const last = [...quarters, ...years].reduce((day, p) => (p.end > day ? p.end : day), "");
  // Some gave a few figures in dollars years ago, which would stand here as if they were the latest.
  const currency = !last || days(last, new Date().toISOString()) > OUT_OF_DATE ? currencySince(data, last) : null;
  if (currency && currency !== "USD") {
    return { quarters: [], years: [], note: `This company reports in another currency (${currency}). Only figures in US dollars are shown so far.` };
  }
  const none = quarters.length === 0 && years.length === 0;
  const missing = none ? [] : missingReports(data, reports);
  const annual = (r: Report) => r.form === "10-K";
  const dated = (list: Period[]) => list.map((p) => ({ ...p, announced: resultsDay(p.end, announcements, reports) }));
  return {
    // A year's report is also where the fourth quarter comes from.
    quarters: dated(withGaps(quarters, missing.map((r) => r.end))),
    years: dated(withGaps(years, missing.filter(annual).map((r) => r.end))),
    missing: missing.map((r) => ({ end: r.end, filed: r.filed, form: r.form })),
    note: none ? "SEC's filings give no US-dollar earnings or sales for this company." : null,
  };
}

/**
 * The latest four quarters' total beside that of the same four some years before: the first of
 * `spans` for which the quarters go back far enough.
 */
export function trailing(quarters: readonly Period[], key: "eps" | "sales", spans: readonly number[] = [3, 2]): Trailing | null {
  const reported = quarters.filter((q) => q[key] !== null);
  const last = reported.at(-1);
  if (!last) return null;
  // Four in a row: a missing quarter would let five quarters' time pass.
  const total = (end: number) => {
    const four = reported.slice(Math.max(0, end - 3), end + 1);
    return four.length === 4 && days(four[0]!.end, four[3]!.end) < 300 ? four.reduce((sum, q) => sum + q[key]!, 0) : null;
  };
  const now = total(reported.length - 1);
  if (now === null) return null;
  for (const years of spans) {
    const then = total(reported.findIndex((q) => Math.abs(days(q.end, last.end) - years * 365.25) <= 25));
    if (then !== null) return { end: last.end, now, then, years };
  }
  return null;
}

const ANNUAL: Record<keyof AnnualFigures, string[]> = {
  netIncome: ["us-gaap:NetIncomeLoss", "us-gaap:ProfitLoss", "ifrs-full:ProfitLoss"],
  grossProfit: ["us-gaap:GrossProfit", "ifrs-full:GrossProfit"],
  operatingIncome: ["us-gaap:OperatingIncomeLoss", "ifrs-full:ProfitLossFromOperatingActivities"],
  equity: [
    "us-gaap:StockholdersEquity",
    "us-gaap:StockholdersEquityIncludingPortionAttributableToNoncontrollingInterest",
    "ifrs-full:Equity",
  ],
  operatingCashFlow: [
    "us-gaap:NetCashProvidedByUsedInOperatingActivities",
    "ifrs-full:CashFlowsFromUsedInOperatingActivities",
  ],
  longTermDebt: ["us-gaap:LongTermDebtNoncurrent", "us-gaap:LongTermDebt", "ifrs-full:NoncurrentPortionOfNoncurrentBorrowings"],
};

/** The figures of the fiscal year ending on `end`: totals over it, and balances on its last day. */
export function annualFigures(data: CompanyFacts, end: string | undefined): AnnualFigures {
  const find = (tags: string[]) => {
    for (const list of credible(data, tags, "USD")) {
      const facts = list.filter(
        (f) => f.end === end && (!f.start || isYear({ start: f.start, end: f.end, val: f.val, derived: false })),
      );
      if (facts.length) return facts.reduce((a, b) => (b.filed >= a.filed ? b : a)).val;
    }
    return null;
  };
  return Object.fromEntries(Object.entries(ANNUAL).map(([key, tags]) => [key, find(tags)])) as unknown as AnnualFigures;
}

/** Profit and equity of the fiscal years ending on `ends`, for return on equity. */
export const yearlyReturns = (data: CompanyFacts, ends: readonly string[]): YearlyReturn[] => ends.map((end) => {
  const { netIncome, equity } = annualFigures(data, end);
  return { end, netIncome, equity };
});
