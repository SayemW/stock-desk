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

/** The day of the last cover that was read from a report's own file. The report after it is in SEC's data some days before its own file is read: until then its average, which may leave a class out, says nothing. */
const lastRead = (data: CompanyFacts) => filed(data, SHARES_TAGS[0]!, "shares").filter((f) => f.byClass).map((f) => f.filed).sort().at(-1) ?? "9999";

/** The number of shares by each day's reports: the one on the cover, or else the first tag's that there is, for the latest and shortest period. */
function byReport(data: CompanyFacts, today: number): Fact[] {
  const found = new Map<string, Fact>(), age = (f: Fact) => today - Date.parse(f.end), until = lastRead(data);
  for (const tag of SHARES_TAGS) {
    const list = filed(data, tag, "shares").filter((f) => f.val > 0 && REPORT.test(f.form ?? "10-Q") && age(f) >= 0 && age(f) <= COUNTS_FOR && (tag === SHARES_TAGS[0] || f.filed <= until));
    list.sort((a, b) => a.end.localeCompare(b.end) || (a.start ?? "").localeCompare(b.start ?? ""));
    for (const [day, fact] of new Map(list.map((f) => [f.filed, f]))) if (!found.has(day)) found.set(day, fact);
  }
  const all = [...found.values()].sort((a, b) => middle(a) - middle(b) || a.filed.localeCompare(b.filed));
  return all.length && age(all.at(-1)!) <= SHARES_FOR ? all : [];
}

/**
 * The number of shares by each report of the last two years, newest last: the one on its cover. Where that gives none,
 * it's the average number in earnings per share. Empty when none is recent.
 * A count filed before a split is put on today's shares, as prices are.
 */
export function shareCounts(data: CompanyFacts, splits: readonly Split[], today = Date.now()): ShareCount[] {
  const counts = byReport(data, today).map(({ filed: from, val }) => ({ from, shares: Math.round(val * sharesSince(splits, from)) }));
  // An older count filed again later, in an amended report, was no news by then.
  return counts.filter((count, i) => counts.slice(i + 1).every((later) => later.from > count.from));
}
