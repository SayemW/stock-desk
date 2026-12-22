// Turns SEC "company facts" into quarters and years of earnings per share and sales.
import { percentChange } from "../shared/series.ts";
import type { AnnualFigures, Financials, Period, Split, Trailing, YearlyReturn } from "../shared/types.ts";

interface Fact {
  start?: string;
  end: string;
  val: number;
  filed: string;
  accn?: string;
  form?: string;
}

// Proxy statements repeat some figures, at times rounded to millions and tagged as dollars.
const isProxy = (f: Fact) => /14[AC]/.test(f.form ?? "");

/** A yearly or quarterly report in SEC's filing index. */
export interface Report {
  form: string;
  accn: string;
  /** The end of the period it covers, and the day it was filed. */
  end: string;
  filed: string;
}

export interface CompanyFacts {
  facts?: Record<string, Record<string, { units: Record<string, Fact[]> }>>;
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

/** What was filed under a tag like "us-gaap:Assets", in one unit. */
function filed(data: CompanyFacts, tag: string, unit: string): Fact[] {
  const [taxonomy, name] = tag.split(":") as [string, string];
  return data.facts?.[taxonomy]?.[name]?.units[unit] ?? [];
}

/** Far more than any correction: thousands or millions written as if they were dollars. */
const MISSCALED = 500;

/**
 * What was filed under each of a figure's tags, without what repeats it wrongly: proxy statements,
 * and amended reports whose pay tables give the profit in thousands, tagged as dollars.
 */
function credible(data: CompanyFacts, tags: readonly string[], unit: string): Fact[][] {
  const lists = tags.map((tag) => filed(data, tag, unit).filter((f) => !isProxy(f)));
  const amended = (f: Fact) => f.form?.endsWith("/A") ?? false;
  const period = (f: Fact) => `${f.start} ${f.end}`;
  if (!lists.some((list) => list.some(amended))) return lists;
  const largest = new Map<string, number>();
  for (const f of lists.flat()) if (!amended(f)) largest.set(period(f), Math.max(Math.abs(f.val), largest.get(period(f)) ?? 0));
  const misscaled = (f: Fact) => amended(f) && f.val !== 0 && (largest.get(period(f)) ?? 0) > MISSCALED * Math.abs(f.val);
  return lists.map((list) => list.filter((f) => !misscaled(f)));
}

/** How many of today's shares one share was when something was filed. */
const sharesSince = (splits: readonly Split[], day: string) => splits.reduce((x, s) => (s.date > day ? x * s.ratio : x), 1);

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
  return [...usual, ...usable];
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
  // From a loss or from nothing a percentage says nothing true.
  if (now === undefined || before === undefined || before <= 0) return null;
  return percentChange(now, before);
}

const marginOf = (income: Value | undefined, sales: Value | undefined) =>
  income && sales && sales.val > 0 ? (100 * income.val) / sales.val : null;

function periods(eps: Value[], sales: Value[], income: Value[], announcements: string[]): Period[] {
  const ends = [...new Set([...eps, ...sales].map((v) => v.end))].sort();
  /** The period's value of one figure, and its change on a year before. */
  const figure = (list: Value[], end: string) => {
    const found = list.find((v) => v.end === end);
    return { found, val: found?.val ?? null, change: change(found?.val, yearBefore(list, end)?.val), derived: found?.derived ?? false };
  };
  return ends.map((end) => {
    const e = figure(eps, end);
    const s = figure(sales, end);
    return {
      start: (e.found ?? s.found)!.start,
      end,
      eps: e.val,
      sales: s.val,
      epsChange: e.change,
      salesChange: s.change,
      margin: marginOf(income.find((v) => v.end === end), s.found),
      epsDerived: e.derived,
      salesDerived: s.derived,
      announced: announcements.find((a) => a > end && days(end, a) <= 100) ?? null,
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
  const older = upTo(former, succeeded);
  return agree(older, newer) ? merged(older, newer) : null;
}

/** The facts about periods ending no later than `day`. */
function upTo(data: CompanyFacts, day: string): CompanyFacts {
  const facts: NonNullable<CompanyFacts["facts"]> = {};
  for (const [taxonomy, tags] of Object.entries(data.facts ?? {})) {
    for (const [tag, { units }] of Object.entries(tags)) {
      (facts[taxonomy] ??= {})[tag] = {
        units: Object.fromEntries(Object.entries(units).map(([unit, list]) => [unit, list.filter((f) => f.end <= day)])),
      };
    }
  }
  return { facts };
}

/** Reports in the index from which the facts hold nothing at all. */
function missingReports(data: CompanyFacts, reports: Report[]): Report[] {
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
  const quarters = periods(withDerivedQuarters(eps), withDerivedQuarters(sales), withDerivedQuarters(income), announcements);
  const years = periods(eps.filter(isYear), sales.filter(isYear), income.filter(isYear), announcements);
  const none = quarters.length === 0 && years.length === 0;
  const missing = none ? [] : missingReports(data, reports);
  const annual = (r: Report) => r.form === "10-K";
  return {
    // A year's report is also where the fourth quarter comes from.
    quarters: withGaps(quarters, missing.map((r) => r.end)),
    years: withGaps(years, missing.filter(annual).map((r) => r.end)),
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

/** An older count says nothing about the company now. */
const SHARES_FOR = 500 * 86_400_000;

/**
 * The count on the latest report's cover. Companies with several share classes often give none
 * there that SEC's data keeps (or only one from years ago), so then it's the average number of
 * shares in the latest earnings per share. Null when neither is recent. A count filed before a
 * split is put on today's shares, as prices are.
 */
export function sharesOutstanding(data: CompanyFacts, splits: readonly Split[], today = Date.now()): number | null {
  const latest = (tag: string) => {
    const facts = filed(data, tag, "shares").filter((f) => !isProxy(f) && Date.parse(f.end) <= today && today - Date.parse(f.end) <= SHARES_FOR);
    // Of those ending last, the one filed last: the shortest period where a report gives two.
    const best = facts.sort((a, b) => a.end.localeCompare(b.end) || a.filed.localeCompare(b.filed) || (a.start ?? "").localeCompare(b.start ?? "")).at(-1);
    return best ? Math.round(best.val * sharesSince(splits, best.filed)) : null;
  };
  return latest("dei:EntityCommonStockSharesOutstanding")
    ?? latest("us-gaap:WeightedAverageNumberOfDilutedSharesOutstanding")
    ?? latest("us-gaap:WeightedAverageNumberOfSharesOutstandingBasic");
}
