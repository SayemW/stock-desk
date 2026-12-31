// Receipts for shares abroad. When one splits, mostly only the number of shares behind it changes: earnings per share,
// which are of one share, then stay as they were filed. The company's own reports tell which kind a split was.
import { filed, sharesSince, type CompanyFacts, type Fact } from "./facts.ts";
import { CONTINUING_TAGS, EPS_TAGS } from "./financials.ts";
import { allSymbols } from "./symbols.ts";
import { daysBefore, TOO_EARLY } from "./unsplit.ts";
import type { Split } from "../shared/types.ts";

const byDay = (a: Fact, b: Fact) => a.filed.localeCompare(b.filed);
/** Any of the splits, and none. More than these between two reports of one period don't happen. */
const choices = (splits: readonly Split[]): Split[][] => splits.reduce<Split[][]>((all, s) => [...all, ...all.map((some) => [...some, s])], [[]]);

/** All reports of each period's earnings per share, but for those per receipt. */
function reportsOf(data: CompanyFacts): Fact[][] {
  const units = (tag: string) => { const [names, name] = tag.split(":") as [string, string]; return Object.keys(data.facts?.[names]?.[name]?.units ?? {}); };
  return [...EPS_TAGS, ...CONTINUING_TAGS].flatMap((tag) => units(tag).flatMap((unit) => [...Map.groupBy(filed(data, tag, unit).filter((f) => f.val && !f.perReceipt), (f) => `${f.start} ${f.end}`).values()].map((list) => list.sort(byDay))));
}

/** For each two reports in a row of one period: which of the splits between them the later one has in it. Its figure is as it was, or on the shares of after one or more: whichever is nearest. */
function told(reports: readonly Fact[][], between: (before: Fact, after: Fact) => Split[]) {
  return reports.flatMap((list) => list.slice(1).flatMap((after, i) => {
    // A report's own file can name a figure twice, which says nothing about what changed between two reports.
    const before = list[i]!, some = before.filed === after.filed ? [] : between(before, after);
    if (!some.length) return [];
    const change = Math.log(Math.abs(after.val / before.val)), off = (these: Split[]) => Math.abs(change + these.reduce((sum, s) => sum + Math.log(s.ratio), 0));
    const own = choices(some).reduce((best, these) => (off(these) < off(best) ? these : best));
    return some.map((split) => ({ split, day: after.filed, isIn: own.includes(split) }));
  }));
}

/** For how many more periods it's so than not. */
const sum = (votes: readonly { isIn: boolean }[]) => votes.reduce((all, { isIn }) => all + (isIn ? 1 : -1), 0);

/**
 * The splits from the day on that the reports have them in. A report from shortly before a split can have it already, as
 * accounts are to have every split of before they are authorised; one that doesn't tells nothing yet.
 */
function asReported(reports: readonly Fact[][], splits: readonly Split[]): Map<Split, Split> {
  const early = told(reports, (before, after) => splits.filter((s) => s.date > before.filed && daysBefore(s.date, TOO_EARLY) <= after.filed));
  return new Map(splits.map((s) => {
    const days = Map.groupBy(early.filter(({ split, day }) => split === s && day < s.date), ({ day }) => day);
    const first = [...days].filter(([, votes]) => sum(votes) > 0).map(([day]) => day).sort()[0];
    return [s, first ? { ...s, date: first } : s];
  }));
}

/** Which splits were the shares' too, each from the day on that the reports have it in, which only the receipt's, and which no report tells of yet. Most of the periods decide. */
export function kindsOf(data: CompanyFacts, splits: readonly Split[]): { own: Split[]; others: Split[]; untold: Split[] } {
  const reports = reportsOf(data), on = asReported(reports, splits), all = [...on.values()];
  const votes = told(reports, (before, after) => all.filter((s) => s.date > before.filed && s.date <= after.filed));
  const of = (s: Split) => sum(votes.filter(({ split }) => split === on.get(s)));
  return { own: splits.filter((s) => of(s) > 0).map((s) => on.get(s)!), others: splits.filter((s) => of(s) <= 0), untold: splits.filter((s) => of(s) === 0) };
}

/** What was filed per receipt on today's receipts, and at every other figure per share, or number of shares, the first split since that no report tells of. */
function put(data: CompanyFacts, others: readonly Split[], untold: readonly Split[]): CompanyFacts {
  const one = (f: Fact): Fact => {
    if (f.perReceipt) return { ...f, val: f.val / sharesSince(others, f.filed) };
    const beforeSplit = untold.map((s) => s.date).filter((day) => day > f.filed).sort()[0];
    return beforeSplit ? { ...f, beforeSplit } : f;
  };
  return { facts: Object.fromEntries(Object.entries(data.facts ?? {}).map(([names, tags]) => [names, Object.fromEntries(Object.entries(tags).map(([tag, { units }]) =>
    [tag, { units: Object.fromEntries(Object.entries(units).map(([unit, list]) => [unit, unit.endsWith("shares") ? list.map(one) : list])) }]))])) };
}

interface OnShares { facts: CompanyFacts; splits: Split[]; isPerShare?: true }

const hasPerReceipt = ({ facts }: CompanyFacts) => Object.values(facts ?? {}).some((tags) => Object.values(tags).some(({ units }) => Object.values(units).some((list) => list.some((f) => f.perReceipt))));

export function ofReceipt(data: CompanyFacts, splits: Split[]): OnShares {
  const { own, others, untold } = kindsOf(data, splits);
  return { facts: put(data, others, untold), splits: own, ...(!hasPerReceipt(data) && { isPerShare: true }) };
}

/** A company's facts and the splits that its earnings per share are to be put right for. For all but receipts, both as they are; whoever reads a company has the list of stocks already. */
export const onItsShares = async (symbol: string, facts: CompanyFacts, splits: Split[]): Promise<OnShares> =>
  ((await allSymbols().catch(() => [])).find((s) => s.symbol === symbol)?.receipt ? ofReceipt(facts, splits) : { facts, splits });
