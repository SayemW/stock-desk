// The profit that belongs to a company's common shares, for earnings per share that have to be estimated:
// without what other owners of its businesses and the holders of preferred shares get.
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

/** By the first way that gives a period: as filed, or worked out from the parts. */
export function commonProfit(data: CompanyFacts, currency: string): { quarters: Value[]; years: Value[] } {
  const all = (tags: string[]) => collect(data, tags, currency, null);
  const lists = { common: all(FOR_COMMON), own: all(OWN), whole: all(WHOLE), others: all(OTHER_OWNERS), preferred: all(PREFERRED) };
  const by = (pick: (values: Value[]) => Value[]) => {
    const { common, own, whole, others, preferred } = Object.fromEntries(Object.entries(lists).map(([name, list]) => [name, new Map(pick(list).map((v) => [v.end, v]))])) as Record<keyof typeof lists, Map<string, Value>>;
    const ends = [...new Set([...common.keys(), ...own.keys(), ...whole.keys()])].sort();
    return ends.map((end) => {
      const filed = common.get(end);
      if (filed) return filed;
      const before = own.get(end), profit = before ?? whole.get(end)!;
      const val = profit.val - (before ? 0 : (others.get(end)?.val ?? 0)) - (preferred.get(end)?.val ?? 0);
      return { ...profit, val };
    });
  };
  return { quarters: by(withDerivedQuarters), years: by((list) => list.filter(isYear)) };
}
