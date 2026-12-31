// Turns SEC "company facts" into quarters and years of earnings per share and sales.
import { onSameShares } from "../shared/periods.ts";
import { epsChangeFrom, percentChange } from "../shared/series.ts";
import { commonProfit, ownersProfit } from "./common-profit.ts";
import { collect, days, isYear, round, withDerivedQuarters, type Value } from "./fact-values.ts";
import { ACCOUNTS, credible, currencyOf, filed, sharesSince, type CompanyFacts, type Fact } from "./facts.ts";
import type { OwnFile } from "./filing-facts.ts";
import { withOneFooting } from "./one-footing.ts";
import { quarterlyEps } from "./quarter-eps.ts";
import { SALES_TAGS, salesOf } from "./sales.ts";
import type { AnnualFigures, Financials, Period, Split, Trailing, YearlyReturn } from "../shared/types.ts";

/** A yearly or quarterly report in SEC's filing index. */
export interface Report {
  form: string;
  accn: string;
  /** The end of the period it covers, and the day it was filed. */
  end: string;
  filed: string;
  /** The file with its figures, where it has one. */
  file?: OwnFile;
}

/** Tags in order of preference: for each period the first that has it wins. */
export const EPS_TAGS = [
  "us-gaap:EarningsPerShareDiluted",
  "us-gaap:EarningsPerShareBasicAndDiluted",
  "us-gaap:EarningsPerShareBasic",
  "us-gaap:NetIncomeLossNetOfTaxPerOutstandingLimitedPartnershipUnitDiluted",
  "ifrs-full:DilutedEarningsLossPerShare",
  "ifrs-full:BasicAndDilutedEarningsLossPerShare",
  "ifrs-full:BasicEarningsLossPerShare",
];
const DILUTED_TAGS = [...EPS_TAGS.slice(0, 2), "ifrs-full:DilutedEarningsLossPerShare"];
/** The same figure for a company with no discontinued business, and all that many of them give. */
export const CONTINUING_TAGS = ["us-gaap:IncomeLossFromContinuingOperationsPerDilutedShare", "ifrs-full:DilutedEarningsLossPerShareFromContinuingOperations"];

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

/** Those without what may become shares, where they're given. */
const BASIC_SHARES_TAGS = [AVERAGE_SHARES_TAGS[2]!, AVERAGE_SHARES_TAGS[4]!, AVERAGE_SHARES_TAGS[1]!, AVERAGE_SHARES_TAGS[0]!, AVERAGE_SHARES_TAGS[3]!];

/** An average count below this part of the shares outstanding is of one small class alone. */
const ALL_CLASSES = 0.2;
/** Profit through the average count may be so many times the earnings per share given for the same days. Further off it's of one class of shares, or another kind of profit. */
const SAME_KIND = 1.4;
/** What a report's own file gives for one class of shares is beside them only where the two are as good as the same: SY Holdings gives it per ADS, of which thirteen are ten shares. */
const SAME_SHARE = 1.05;
/** Below this, cents say too little about how many shares there are. */
const ROUNDED = 0.05;

/** How many times the earnings per share given the ones worked out are, by the last period that has both. */
function timesGiven(given: readonly Value[], incomes: readonly Value[], shares: ReadonlyMap<string, Value>): number | undefined {
  return given.flatMap((eps) => {
    const count = shares.get(`${eps.start} ${eps.end}`)?.val, income = incomes.find((v) => v.start === eps.start && v.end === eps.end);
    return count && income && Math.abs(eps.val) >= ROUNDED && eps.val * income.val > 0 ? [{ end: eps.end, times: income.val / eps.val / count }] : [];
  }).sort((a, b) => a.end.localeCompare(b.end)).at(-1)?.times;
}
const isWithin = (times: number, most: number) => times <= most && times >= 1 / most;

/**
 * Earnings per share worked out for a company that gives none, or has stopped: for the periods after
 * the last one it gave. What only a report's own file has, by class of shares, ends nothing where the
 * two agree: such files are read of the newest reports alone, and the periods before keep the estimate.
 */
function workedOut(data: CompanyFacts, splits: Split[], given: readonly Value[], currency: string): Value[] {
  const incomes = collect(data, COMMON_INCOME_TAGS, currency, null);
  // On today's shares, as the averages are.
  const counts = filed(data, "dei:EntityCommonStockSharesOutstanding", "shares").map((f) => ({ end: f.end, val: f.val * sharesSince(splits, f.filed) }));
  /** The shares outstanding nearest to a day: the number can grow many times over in some years. */
  const outstanding = (day: string) => counts.reduce<(typeof counts)[number] | null>((a, b) => (a && Math.abs(days(a.end, day)) <= Math.abs(days(b.end, day)) ? a : b), null)?.val ?? 0;
  // Dividing by the ratio, as for amounts per share, is the wrong way round for a count.
  const shares = new Map(collect(data, AVERAGE_SHARES_TAGS, "shares", splits.map((s) => ({ ...s, ratio: 1 / s.ratio })))
    .filter((v) => v.val > 0).map((v) => [`${v.start} ${v.end}`, v]));
  const times = timesGiven(given, incomes, shares), beside = timesGiven(given.filter((v) => v.byClass), incomes, shares);
  if (times !== undefined && !isWithin(times, SAME_KIND)) return [];
  const ending = beside !== undefined && isWithin(beside, SAME_SHARE) ? given.filter((v) => !v.byClass) : given;
  const last = ending.reduce((day, v) => (v.end > day ? v.end : day), ""), has = new Set(given.map((v) => `${v.start} ${v.end}`));
  return incomes.filter((v) => v.end > last && !has.has(`${v.start} ${v.end}`)).flatMap((v) => {
    const count = shares.get(`${v.start} ${v.end}`);
    const isWhole = count && count.val > outstanding(v.end) * ALL_CLASSES;
    return isWhole ? [{ ...v, val: round(v.val / count.val), workedOut: true as const, ...(count.beforeSplit && { beforeSplit: count.beforeSplit }) }] : [];
  });
}

/**
 * Earnings per share, with continuing operations' where nothing else is given. Not within a year of
 * a period for which the two differ: a business was discontinued then, and a quarter worked out from
 * a total of one kind and a total of the other would be wrong.
 */
function earnings(data: CompanyFacts, splits: Split[], currency: string): Value[] {
  const unit = `${currency}/shares`;
  const usual = collect(data, EPS_TAGS, unit, splits);
  const continuing = collect(data, CONTINUING_TAGS, unit, splits);
  const key = (v: Value) => `${v.start} ${v.end}`;
  const total = new Map(collect(data, DILUTED_TAGS, unit, splits).map((v) => [key(v), v.val]));
  const differ = continuing.filter((v) => (total.get(key(v)) ?? v.val) !== v.val);
  const given = new Set(usual.map(key));
  const usable = continuing.filter((v) => !given.has(key(v)) && !differ.some((d) => Math.abs(days(d.end, v.end)) <= 380));
  const reported = [...usual, ...usable];
  return [...reported, ...workedOut(data, splits, reported, currency)];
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

function periods(eps: Value[], sales: Value[], income: Value[], common: Value[]): Period[] {
  const ends = [...new Set([...eps, ...sales].map((v) => v.end))].sort();
  /** The period's value of one figure, and the one a year before. */
  const figure = (list: Value[], end: string) => {
    const found = list.find((v) => v.end === end);
    const before = yearBefore(list, end);
    return { found, val: found?.val ?? null, before: before && found && onSameShares(before, found) ? before.val : undefined, derived: found?.derived ?? false };
  };
  return ends.map((end) => {
    const e = figure(eps, end);
    const s = figure(sales, end);
    const profit = income.find((v) => v.end === end), forCommon = common.find((v) => v.end === end);
    return {
      start: (e.found ?? s.found)!.start,
      end,
      eps: e.val,
      sales: s.val,
      ...epsChangeFrom(e.val, e.before),
      salesChange: change(s.found?.val, s.before),
      margin: marginOf(profit, s.found),
      ...(forCommon && forCommon.val !== profit?.val && { common: forCommon.val }),
      epsDerived: e.derived,
      ...(e.found?.beforeSplit && { beforeSplit: e.found.beforeSplit }),
      ...(e.found?.workedOut && { epsWorkedOut: true as const }),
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

/** Whether there are earnings or sales among the facts, other than zero: a new parent has only the number of its shares at first, or the balance sheet of an empty company. */
export const hasBusiness = (data: CompanyFacts): boolean => [...EPS_TAGS, ...SALES_TAGS].some((tag) => {
  const [taxonomy, name] = tag.split(":") as [string, string];
  return Object.values(data.facts?.[taxonomy]?.[name]?.units ?? {}).some((list) => list.some((f) => f.val !== 0));
});

/**
 * One company's facts under two SEC numbers, as when a new holding company takes over. Null unless
 * the two report the same figures, other than zero, for periods ending on at least two days, and
 * seldom different ones: a name alone doesn't make them one company. While the new one has no
 * earnings or sales they are the old one's. Only what the old company reports for periods up to
 * `succeeded` is taken: it may go on reporting on its own.
 */
export function joinFacts(former: CompanyFacts, newer: CompanyFacts, succeeded: string): CompanyFacts | null {
  const older = only(former, (f) => f.end <= succeeded);
  // What an empty company had before it became the parent, some hundred dollars, isn't the old one's.
  if (!hasBusiness(newer)) return merged(older, only(newer, (f) => f.end > succeeded));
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
  // Of some reports from abroad it has the number of shares alone, and nothing of the accounts.
  const held = new Set(ACCOUNTS.flatMap((names) => Object.values(data.facts?.[names] ?? {})).flatMap(({ units }) => Object.values(units).flatMap((list) => list.map((f) => f.accn))));
  // With no facts at all the company doesn't file them this way: nothing in particular is missing.
  return Object.keys(data.facts ?? {}).length === 0 ? [] : reports.filter((r) => !held.has(r.accn));
}

/** Reports with accounts among the facts but without earnings per share for the company as a whole: some give them by class of shares alone. */
export function withoutPerShare(data: CompanyFacts, reports: Report[]): Report[] {
  const gives = new Set(EPS_TAGS.flatMap((tag) => {
    const [taxonomy, name] = tag.split(":") as [string, string];
    return Object.values(data.facts?.[taxonomy]?.[name]?.units ?? {}).flatMap((list) => list.map((f) => f.accn));
  })), missing = new Set(missingReports(data, reports));
  return Object.keys(data.facts ?? {}).length === 0 ? [] : reports.filter((r) => !gives.has(r.accn) && !missing.has(r));
}

/** The yearly report of three years before the newest one: the two have three years each, so that growth over three and five years can be told. */
export function threeYearsBefore(reports: Report[]): Report | undefined {
  const yearly = reports.filter((r) => /^(?:10-K|20-F|40-F)/.test(r.form)).sort((a, b) => b.end.localeCompare(a.end)), [newest] = yearly;
  return newest && yearly.find((r) => Math.abs(days(r.end, newest.end) - 3 * 365.25) <= 40);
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

/** `announcements` are the days of results announcements, oldest first. */
export function financials(
  data: CompanyFacts,
  splits: Split[],
  announcements: string[] = [],
  reports: Report[] = [],
): Financials {
  const currency = currencyOf(data);
  const eps = earnings(data, splits, currency);
  const sales = salesOf(data, currency);
  const income = ownersProfit(data, currency);
  const common = commonProfit(data, currency);
  const own = quarterlyEps(eps, data, splits, currency, { income: COMMON_INCOME_TAGS, shares: BASIC_SHARES_TAGS });
  const quarters = periods(own, withOneFooting(withDerivedQuarters(sales), sales, credible(data, SALES_TAGS, currency)), income.quarters, common.quarters);
  const years = periods(eps.filter(isYear), sales.filter(isYear), income.years, common.years);
  const none = quarters.length === 0 && years.length === 0;
  // A quarter without sales whose earnings can't be told keeps its place: the ones beside it don't follow each other.
  const told = new Set(own.map((v) => v.end)), untold = withDerivedQuarters(eps).map((v) => v.end).filter((end) => !told.has(end));
  const missing = none ? [] : missingReports(data, reports);
  const annual = (r: Report) => r.form !== "10-Q";
  const dated = (list: Period[]) => list.map((p) => ({ ...p, announced: resultsDay(p.end, announcements, reports) }));
  return {
    // A year's report is also where the fourth quarter comes from.
    quarters: dated(withGaps(quarters, [...missing.filter((r) => r.form.startsWith("10-")).map((r) => r.end), ...untold])),
    years: dated(withGaps(years, missing.filter(annual).map((r) => r.end))),
    missing: missing.map((r) => ({ end: r.end, filed: r.filed, form: r.form })),
    note: none ? "SEC's filings give no earnings or sales for this company." : null,
    ...(currency !== "USD" && { currency }),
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
    return four.length === 4 && days(four[0]!.end, four[3]!.end) < 300 && (key === "sales" || four.every((q) => onSameShares(q, last))) ? four.reduce((sum, q) => sum + q[key]!, 0) : null;
  };
  const now = total(reported.length - 1);
  if (now === null) return null;
  for (const years of spans) {
    const then = total(reported.findIndex((q) => Math.abs(days(q.end, last.end) - years * 365.25) <= 25));
    if (then !== null) return { end: last.end, now, then, years };
  }
  return null;
}

const ANNUAL: Record<Exclude<keyof AnnualFigures, "netIncome">, string[]> = {
  grossProfit: ["us-gaap:GrossProfit", "ifrs-full:GrossProfit"],
  operatingIncome: ["us-gaap:OperatingIncomeLoss", "ifrs-full:ProfitLossFromOperatingActivities"],
  equity: [
    "us-gaap:StockholdersEquity",
    "us-gaap:StockholdersEquityIncludingPortionAttributableToNoncontrollingInterest",
    "ifrs-full:EquityAttributableToOwnersOfParent",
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
  const currency = currencyOf(data);
  const find = (tags: string[]) => {
    for (const list of credible(data, tags, currency)) {
      const facts = list.filter(
        (f) => f.end === end && (!f.start || isYear({ start: f.start, end: f.end, val: f.val, derived: false })),
      );
      if (facts.length) return facts.reduce((a, b) => (b.filed >= a.filed ? b : a)).val;
    }
    return null;
  };
  const netIncome = ownersProfit(data, currency).years.find((v) => v.end === end)?.val ?? null;
  return { netIncome, ...Object.fromEntries(Object.entries(ANNUAL).map(([key, tags]) => [key, find(tags)])) } as AnnualFigures;
}

/** Profit and equity of the fiscal years ending on `ends`, for return on equity. */
export const yearlyReturns = (data: CompanyFacts, ends: readonly string[]): YearlyReturn[] => ends.map((end) => {
  const { netIncome, equity } = annualFigures(data, end);
  return { end, netIncome, equity };
});
