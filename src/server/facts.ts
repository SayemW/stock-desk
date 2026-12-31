// SEC's "company facts": what was filed under each tag, and what of it to trust.
import type { ShareCount, Split } from "../shared/types.ts";

export interface Fact {
  start?: string;
  end: string;
  val: number;
  filed: string;
  accn?: string;
  form?: string;
  /** The class of shares it is of, where more than one is listed. */
  ofClass?: string;
  /** From a report's own file, which gives it by class of shares alone; a number of shares is the sum of the classes. */
  byClass?: true;
  /** Of one receipt for shares, not of one share. */
  perReceipt?: true;
  /** Of a share as it was before this day's split of the receipt for it: no report since tells whether the shares were split too. */
  beforeSplit?: string;
}

// Proxy statements repeat some figures, at times rounded to millions and tagged as dollars.
const isProxy = (f: Fact) => /14[AC]/.test(f.form ?? "");

/** The unit of an amount of money, unlike "USD/shares". */
const CURRENCY = /^[A-Z]{3}$/;

export interface CompanyFacts {
  facts?: Record<string, Record<string, { units: Record<string, Fact[]> }>>;
}

/** What was filed under a tag like "us-gaap:Assets", in one unit. */
export function filed(data: CompanyFacts, tag: string, unit: string): Fact[] {
  const [taxonomy, name] = tag.split(":") as [string, string];
  return data.facts?.[taxonomy]?.[name]?.units[unit] ?? [];
}

/** Long enough for a company that reports once a year, with the time it takes to file. */
const LATELY = 550 * 86_400_000;

/** The names for what stands in a company's accounts. Others say what it pays SEC for the notes it sells, always in dollars. */
export const ACCOUNTS = ["us-gaap", "ifrs-full"];

/**
 * The currency a company reports in, like "EUR": the one most of its amounts of late are in. Some also
 * give the latest year in dollars, so where as many are in two, it's the one with more in all years.
 */
export function currencyOf(data: CompanyFacts, today = Date.now()): string {
  const since = new Date(today - LATELY).toISOString().slice(0, 10), amounts = new Map<string, { late: number; all: number }>();
  for (const { units } of ACCOUNTS.flatMap((names) => Object.values(data.facts?.[names] ?? {}))) {
    for (const [unit, list] of Object.entries(units)) {
      if (!CURRENCY.test(unit)) continue;
      const { late, all } = amounts.get(unit) ?? { late: 0, all: 0 };
      amounts.set(unit, { late: late + list.filter((f) => f.end > since).length, all: all + list.length });
    }
  }
  const [most] = [...amounts].sort(([, a], [, b]) => b.late - a.late || b.all - a.all);
  return most?.[0] ?? "USD";
}

/** Far more than any correction: thousands or millions written as if they were dollars. */
const MISSCALED = 500;

/** An announcement can hold the accounts of a company that was taken over: for periods that no report of its own has. */
function ownPeriods(lists: Fact[][]): Fact[][] {
  const announced = (f: Fact) => f.form?.startsWith("8-K") ?? false, period = (f: Fact) => `${f.start} ${f.end}`;
  const reported = new Set(lists.flat().filter((f) => !announced(f)).map(period));
  return reported.size ? lists.map((list) => list.filter((f) => !announced(f) || reported.has(period(f)))) : lists;
}

/**
 * What was filed under each of a figure's tags, without what isn't the company's or repeats it wrongly:
 * the accounts of one it took over, proxy statements, and amended reports whose pay tables give the profit in thousands, tagged as dollars.
 */
export function credible(data: CompanyFacts, tags: readonly string[], unit: string): Fact[][] {
  const lists = ownPeriods(tags.map((tag) => filed(data, tag, unit).filter((f) => !isProxy(f))));
  const amended = (f: Fact) => f.form?.endsWith("/A") ?? false;
  const period = (f: Fact) => `${f.start} ${f.end}`;
  // Amounts per share differ as much between filings before and after a large split.
  if (!CURRENCY.test(unit) || !lists.some((list) => list.some(amended))) return lists;
  const largest = new Map<string, number>();
  for (const f of lists.flat()) if (!amended(f)) largest.set(period(f), Math.max(Math.abs(f.val), largest.get(period(f)) ?? 0));
  const misscaled = (f: Fact) => amended(f) && f.val !== 0 && (largest.get(period(f)) ?? 0) > MISSCALED * Math.abs(f.val);
  return lists.map((list) => list.filter((f) => !misscaled(f)));
}

/** Without what was filed before a day per share, or as a number of shares: for when the splits before that day aren't known. */
export function withoutShares(data: CompanyFacts, since: string): CompanyFacts {
  const facts = Object.entries(data.facts ?? {}).map(([taxonomy, tags]) => [taxonomy, Object.fromEntries(Object.entries(tags).map(([tag, { units }]) =>
    [tag, { units: Object.fromEntries(Object.entries(units).map(([unit, list]) => [unit, unit.endsWith("shares") ? list.filter((f) => f.filed >= since) : list])) }]))]);
  return { facts: Object.fromEntries(facts) as CompanyFacts["facts"] };
}

/** How many of today's shares one share was when something was filed. */
export const sharesSince = (splits: readonly Split[], day: string) => splits.reduce((x, s) => (s.date > day ? x * s.ratio : x), 1);

/** An older count says nothing about the company now. */
const SHARES_FOR = 500 * 86_400_000;
/** Some report once a year, and then the count before is needed for the prices of a year ago. */
const COUNTS_FOR = 900 * 86_400_000;

const SHARES_TAGS = [
  "dei:EntityCommonStockSharesOutstanding",
  "us-gaap:WeightedAverageNumberOfDilutedSharesOutstanding",
  "us-gaap:WeightedAverageNumberOfSharesOutstandingBasic",
];

/** Only a report of a quarter or a year, also of a changed year and an amended one, says how many shares a company has now. A
 * prospectus tells of before the sale, and of a company abroad nothing tells whether what is listed here is one of those shares or a receipt for several. */
const REPORT = /^10-[KQ]T?(?:\/A)?$/;

/** The day whose number of shares a fact tells: for an average, the middle of its period. */
const middle = ({ start, end }: Fact) => (Date.parse(start ?? end) + Date.parse(end)) / 2;

/** The facts of one tag that say how many shares there were in the last two years, the latest of them last. */
function recentCounts(data: CompanyFacts, tag: string, today: number): Fact[] {
  const age = (f: Fact) => today - Date.parse(f.end);
  const facts = filed(data, tag, "shares").filter((f) => f.val > 0 && REPORT.test(f.form ?? "10-Q") && age(f) >= 0 && age(f) <= COUNTS_FOR);
  // Of those ending last, the one filed last: the shortest period where a report gives two.
  facts.sort((a, b) => a.end.localeCompare(b.end) || a.filed.localeCompare(b.filed) || (a.start ?? "").localeCompare(b.start ?? ""));
  return facts.length && age(facts.at(-1)!) <= SHARES_FOR ? facts : [];
}

/** All from covers, or all averages, whichever tell of the latest day: never both, as an average may leave a class out. A cover read from a
 * report's own file goes before any average: that of the report after it is in SEC's data some days before its own file is read. */
function ofOneKind(data: CompanyFacts, today: number): Fact[] {
  const lists = SHARES_TAGS.map((tag) => recentCounts(data, tag, today)), day = (list: readonly Fact[]) => (list.length ? middle(list.at(-1)!) : 0);
  return lists[0]!.some((f) => f.byClass) ? lists[0]! : lists.reduce((best, list) => (day(list) > day(best) ? list : best));
}

/**
 * The number of shares by each report of the last two years, newest last: the one on its cover. For a company whose covers
 * give none, or none lately, they are the average numbers in earnings per share. Empty when none is recent.
 * A count filed before a split is put on today's shares, as prices are.
 */
export function shareCounts(data: CompanyFacts, splits: readonly Split[], today = Date.now()): ShareCount[] {
  const latest = new Map<string, ShareCount>();
  for (const { filed: from, val } of ofOneKind(data, today)) {
    // Set again at the end, to stay in the order of what they count.
    latest.delete(from);
    latest.set(from, { from, shares: Math.round(val * sharesSince(splits, from)) });
  }
  // An older count filed again later, in an amended report, was no news by then.
  const counts = [...latest.values()];
  return counts.filter((count, i) => counts.slice(i + 1).every((later) => later.from > count.from));
}
