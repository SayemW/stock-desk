// Turns SEC "company facts" into quarters and years of earnings per share and sales.
import { percentChange } from "../shared/series.ts";
import type { Financials, Period, Split } from "../shared/types.ts";

interface Fact {
  start?: string;
  end: string;
  val: number;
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
  "ifrs-full:DilutedEarningsLossPerShare",
  "ifrs-full:BasicAndDilutedEarningsLossPerShare",
];
const SALES_TAGS = [
  "us-gaap:Revenues",
  "us-gaap:RevenueFromContractWithCustomerExcludingAssessedTax",
  "us-gaap:RevenueFromContractWithCustomerIncludingAssessedTax",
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
      if (!f.start) continue;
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

function periods(eps: Value[], sales: Value[], announcements: string[]): Period[] {
  const ends = [...new Set([...eps, ...sales].map((v) => v.end))].sort();
  return ends.map((end) => {
    const e = eps.find((v) => v.end === end);
    const s = sales.find((v) => v.end === end);
    return {
      start: (e ?? s)!.start,
      end,
      eps: e?.val ?? null,
      sales: s?.val ?? null,
      epsChange: change(e?.val, yearBefore(eps, end)?.val),
      salesChange: change(s?.val, yearBefore(sales, end)?.val),
      epsDerived: e?.derived ?? false,
      salesDerived: s?.derived ?? false,
      announced: announcements.find((a) => a > end && days(end, a) <= 100) ?? null,
    };
  });
}

/** `announcements` are the days of results announcements, oldest first. */
export function financials(data: CompanyFacts, splits: Split[], announcements: string[] = []): Financials {
  const eps = collect(data, EPS_TAGS, "USD/shares", splits);
  const sales = collect(data, SALES_TAGS, "USD", null);
  const quarters = periods(withDerivedQuarters(eps), withDerivedQuarters(sales), announcements);
  const years = periods(eps.filter(isYear), sales.filter(isYear), announcements);
  const none = quarters.length === 0 && years.length === 0;
  return {
    quarters,
    years,
    note: none ? "SEC's filings give no US-dollar earnings or sales for this company." : null,
  };
}
