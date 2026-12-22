// Turns SEC "company facts" into quarters and years of earnings per share and sales.
import { percentChange } from "../shared/series.ts";
import type { AnnualFigures, Financials, Period, Split, Trailing } from "../shared/types.ts";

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
  for (const tag of tags) {
    const [taxonomy, name] = tag.split(":") as [string, string];
    const latest = new Map<string, Fact>();
    for (const f of data.facts?.[taxonomy]?.[name]?.units[unit] ?? []) {
      if (!f.start || isProxy(f)) continue;
      const key = `${f.start} ${f.end}`;
      const seen = latest.get(key);
      if (!seen || f.filed >= seen.filed) latest.set(key, f);
    }
    for (const [key, f] of latest) {
      if (periods.has(key)) continue;
      // Per-share values filed before a split are on the old share count.
      const factor = splits?.reduce((x, s) => (s.date > f.filed ? x * s.ratio : x), 1) ?? 1;
      periods.set(key, { start: f.start!, end: f.end, val: round(f.val / factor), derived: false });
    }
  }
  return [...periods.values()];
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

function periods(eps: Value[], sales: Value[], income: Value[], announcements: string[]): Period[] {
  const ends = [...new Set([...eps, ...sales].map((v) => v.end))].sort();
  return ends.map((end) => {
    const e = eps.find((v) => v.end === end);
    const s = sales.find((v) => v.end === end);
    const n = income.find((v) => v.end === end);
    return {
      start: (e ?? s)!.start,
      end,
      eps: e?.val ?? null,
      sales: s?.val ?? null,
      epsChange: change(e?.val, yearBefore(eps, end)?.val),
      salesChange: change(s?.val, yearBefore(sales, end)?.val),
      margin: n && s && s.val > 0 ? (100 * n.val) / s.val : null,
      epsDerived: e?.derived ?? false,
      salesDerived: s?.derived ?? false,
      announced: announcements.find((a) => a > end && days(end, a) <= 100) ?? null,
    };
  });
}

/**
 * One company's facts under two SEC numbers, as when a new holding company takes over. Null unless
 * the two report the same figures, other than zero, for periods ending on at least two days, and
 * seldom different ones: a name alone doesn't make them one company. Only what the old company
 * reports for periods up to `succeeded` is taken: it may go on reporting on its own.
 */
export function joinFacts(former: CompanyFacts, newer: CompanyFacts, succeeded: string): CompanyFacts | null {
  const older = upTo(former, succeeded);
  const same = new Set<string>();
  let equal = 0;
  let different = 0;
  const facts: NonNullable<CompanyFacts["facts"]> = {};
  for (const data of [older, newer]) {
    for (const [taxonomy, tags] of Object.entries(data.facts ?? {})) {
      for (const [tag, { units }] of Object.entries(tags)) {
        const into = ((facts[taxonomy] ??= {})[tag] ??= { units: {} });
        for (const [unit, list] of Object.entries(units)) into.units[unit] = (into.units[unit] ?? []).concat(list);
      }
    }
  }
  for (const tag of [...EPS_TAGS, ...SALES_TAGS, "us-gaap:Assets"]) {
    const [taxonomy, name] = tag.split(":") as [string, string];
    for (const [unit, list] of Object.entries(newer.facts?.[taxonomy]?.[name]?.units ?? {})) {
      const before = new Map<string, number>();
      for (const f of older.facts?.[taxonomy]?.[name]?.units[unit] ?? []) before.set(`${f.start} ${f.end}`, f.val);
      for (const f of new Map(list.map((f) => [`${f.start} ${f.end}`, f])).values()) {
        const value = before.get(`${f.start} ${f.end}`);
        if (value === undefined || (value === 0 && f.val === 0)) continue;
        if (value === f.val) {
          equal++;
          same.add(f.end);
        } else different++;
      }
    }
  }
  return same.size >= 2 && different <= equal / 4 ? { facts } : null;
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
  const eps = collect(data, EPS_TAGS, "USD/shares", splits);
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

const DAYS = (from: string, to: string) => (Date.parse(to) - Date.parse(from)) / 86_400_000;

/** The latest four quarters' total beside that of the same four three years before, or two. */
export function trailing(quarters: readonly Period[], key: "eps" | "sales"): Trailing | null {
  const reported = quarters.filter((q) => q[key] !== null);
  const last = reported.at(-1);
  if (!last) return null;
  // Four in a row: a missing quarter would let five quarters' time pass.
  const total = (end: number) => {
    const four = reported.slice(Math.max(0, end - 3), end + 1);
    return four.length === 4 && DAYS(four[0]!.end, four[3]!.end) < 300 ? four.reduce((sum, q) => sum + q[key]!, 0) : null;
  };
  const now = total(reported.length - 1);
  if (now === null) return null;
  for (const years of [3, 2]) {
    const then = total(reported.findIndex((q) => Math.abs(DAYS(q.end, last.end) - years * 365.25) <= 25));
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
    for (const tag of tags) {
      const [taxonomy, name] = tag.split(":") as [string, string];
      const facts = (data.facts?.[taxonomy]?.[name]?.units.USD ?? []).filter(
        (f) => f.end === end && !isProxy(f) && (!f.start || isYear({ start: f.start, end: f.end, val: f.val, derived: false })),
      );
      if (facts.length) return facts.reduce((a, b) => (b.filed >= a.filed ? b : a)).val;
    }
    return null;
  };
  return Object.fromEntries(Object.entries(ANNUAL).map(([key, tags]) => [key, find(tags)])) as unknown as AnnualFigures;
}

/** An older count says nothing about the company now. */
const SHARES_FOR = 500 * 86_400_000;

/**
 * The count on the latest report's cover. Companies with several share classes often give none
 * there that SEC's data keeps (or only one from years ago), so then it's the average number of
 * shares in the latest earnings per share. Null when neither is recent.
 */
export function sharesOutstanding(data: CompanyFacts, today = Date.now()): number | null {
  const latest = (tag: string) => {
    const [space, name] = tag.split(":") as [string, string];
    const facts = (data.facts?.[space]?.[name]?.units.shares ?? []).filter((f) => !isProxy(f) && Date.parse(f.end) <= today && today - Date.parse(f.end) <= SHARES_FOR);
    // Of those ending last, the one filed last: the shortest period where a report gives two.
    const best = facts.sort((a, b) => a.end.localeCompare(b.end) || a.filed.localeCompare(b.filed) || (a.start ?? "").localeCompare(b.start ?? "")).at(-1);
    return best?.val ?? null;
  };
  return latest("dei:EntityCommonStockSharesOutstanding")
    ?? latest("us-gaap:WeightedAverageNumberOfDilutedSharesOutstanding")
    ?? latest("us-gaap:WeightedAverageNumberOfSharesOutstandingBasic");
}
