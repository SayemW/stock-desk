// Receipts for shares abroad. When one splits, mostly only the number of shares behind it changes: earnings per share,
// which are of one share, then stay as they were filed. The company's own reports tell which kind a split was.
import { filed, sharesSince, type CompanyFacts, type Fact } from "./facts.ts";
import { EPS_TAGS } from "./financials.ts";
import { allSymbols } from "./symbols.ts";
import type { Split } from "../shared/types.ts";

const byDay = (a: Fact, b: Fact) => a.filed.localeCompare(b.filed);
/** Any of the splits, and none. More than these between two reports of one period don't happen. */
const choices = (splits: readonly Split[]): Split[][] => splits.reduce<Split[][]>((all, s) => [...all, ...all.map((some) => [...some, s])], [[]]);

/** All reports of each period's earnings per share, but for those per receipt. */
function reportsOf(data: CompanyFacts): Fact[][] {
  const units = (tag: string) => { const [names, name] = tag.split(":") as [string, string]; return Object.keys(data.facts?.[names]?.[name]?.units ?? {}); };
  return EPS_TAGS.flatMap((tag) => units(tag).flatMap((unit) => [...Map.groupBy(filed(data, tag, unit).filter((f) => f.val && !f.perReceipt), (f) => `${f.start} ${f.end}`).values()]));
}

/**
 * Which splits were the shares' too, and which no report tells of yet. Where a period was filed before some splits and
 * again after them, its figure is as it was, or on the shares of after one or more: whichever is nearest. Most of the periods decide.
 */
export function kindsOf(data: CompanyFacts, splits: readonly Split[]): { own: Split[]; untold: Split[] } {
  const votes = new Map(splits.map((s) => [s, 0]));
  for (const list of reportsOf(data)) {
    list.sort(byDay);
    for (const [i, after] of list.slice(1).entries()) {
      const before = list[i]!, between = splits.filter((s) => s.date > before.filed && s.date <= after.filed);
      if (!between.length) continue;
      const change = Math.log(Math.abs(after.val / before.val)), off = (some: Split[]) => Math.abs(change + some.reduce((sum, s) => sum + Math.log(s.ratio), 0));
      const own = choices(between).reduce((best, some) => (off(some) < off(best) ? some : best));
      for (const s of between) votes.set(s, votes.get(s)! + (own.includes(s) ? 1 : -1));
    }
  }
  return { own: splits.filter((s) => votes.get(s)! > 0), untold: splits.filter((s) => votes.get(s) === 0) };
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
  const { own, untold } = kindsOf(data, splits);
  return { facts: put(data, splits.filter((s) => !own.includes(s)), untold), splits: own, ...(!hasPerReceipt(data) && { isPerShare: true }) };
}

/** A company's facts and the splits that its earnings per share are to be put right for. For all but receipts, both as they are; whoever reads a company has the list of stocks already. */
export const onItsShares = async (symbol: string, facts: CompanyFacts, splits: Split[]): Promise<OnShares> =>
  ((await allSymbols().catch(() => [])).find((s) => s.symbol === symbol)?.receipt ? ofReceipt(facts, splits) : { facts, splits });
