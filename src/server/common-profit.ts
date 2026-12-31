// The profit that belongs to a company's owners, without what other owners of its businesses get. For margins and the
// return on equity; for earnings per share that have to be estimated, also without what the holders of preferred shares get.
import type { CompanyFacts } from "./facts.ts";
import { collect, isYear, withDerivedQuarters, type Value } from "./fact-values.ts";

const FOR_COMMON = ["us-gaap:NetIncomeLossAvailableToCommonStockholdersBasic"];
/** Already without the other owners' part. */
const OWN = ["us-gaap:NetIncomeLoss", "ifrs-full:ProfitLossAttributableToOwnersOfParent"];
const WHOLE = ["us-gaap:ProfitLoss", "ifrs-full:ProfitLoss"];
const OTHER_OWNERS = [
  "us-gaap:NetIncomeLossAttributableToNoncontrollingInterest",
  "us-gaap:NetIncomeLossAttributableToNonredeemableNoncontrollingInterest",
  "ifrs-full:ProfitLossAttributableToNoncontrollingInterests",
];
const PREFERRED = ["us-gaap:PreferredStockDividendsIncomeStatementImpact"];

type Pick = (values: Value[]) => Value[];
export interface Profit { quarters: Value[]; years: Value[] }

/** What `of` makes of each period of `lists`, by its end: of the quarters and of the years. */
function byPeriod<K extends string>(lists: Record<K, Value[]>, of: (at: (name: K) => Value | undefined) => Value | undefined): Profit {
  const by = (pick: Pick) => {
    const maps = new Map((Object.entries(lists) as [K, Value[]][]).map(([name, list]) => [name, new Map(pick(list).map((v) => [v.end, v]))]));
    const ends = [...new Set([...maps.values()].flatMap((map) => [...map.keys()]))].sort();
    return ends.flatMap((end) => of((name) => maps.get(name)!.get(end)) ?? []);
  };
  return { quarters: by(withDerivedQuarters), years: by((list) => list.filter(isYear)) };
}

/**
 * The profit of the company's owners, preferred shares included, as their equity includes them: as filed, or the whole one
 * without the other owners' part. The one for common shares alone only where nothing else is filed. A company that gives
 * its year by one name and its nine months by another has a last quarter from the two.
 */
export function ownersProfit(data: CompanyFacts, currency: string): Profit {
  const all = (tags: string[]) => collect(data, tags, currency, null);
  const lists = { own: all(OWN), whole: all(WHOLE), others: all(OTHER_OWNERS), common: all(FOR_COMMON) };
  const of = (at: (name: keyof typeof lists) => Value | undefined) => {
    const whole = at("whole");
    return at("own") ?? (whole ? { ...whole, val: whole.val - (at("others")?.val ?? 0) } : at("common"));
  };
  const found = byPeriod(lists, of), told = new Set(found.quarters.map((v) => v.end));
  const key = (v: Value) => `${v.start} ${v.end}`, maps = new Map(Object.entries(lists).map(([name, list]) => [name, new Map(list.map((v) => [key(v), v]))]));
  const filed = [...new Set(Object.values(lists).flat().map(key))].flatMap((period) => of((name) => maps.get(name)!.get(period)) ?? []);
  const between = withDerivedQuarters(filed).filter((v) => v.derived && !told.has(v.end));
  return { quarters: [...found.quarters, ...between].sort((a, b) => a.end.localeCompare(b.end)), years: found.years };
}

/** By the first way that gives a period: as filed, or worked out from the parts. */
export function commonProfit(data: CompanyFacts, currency: string): Profit {
  const all = (tags: string[]) => collect(data, tags, currency, null);
  return byPeriod({ common: all(FOR_COMMON), own: all(OWN), whole: all(WHOLE), others: all(OTHER_OWNERS), preferred: all(PREFERRED) }, (at) => {
    const filed = at("common"), before = at("own"), profit = before ?? at("whole");
    if (filed || !profit) return filed;
    return { ...profit, val: profit.val - (before ? 0 : (at("others")?.val ?? 0)) - (at("preferred")?.val ?? 0) };
  });
}
