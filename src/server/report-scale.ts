// Whole reports filed a thousand times too large or too small: thousands written as if they were units of money.
import { ACCOUNTS, CURRENCY, filed, isProxy, type CompanyFacts, type Fact } from "./facts.ts";

const TIMES = 1000;
/** So many figures of other reports have to be a thousand times off, and this many times those that are the same: what was raised, say, stands in words as well. */
const FIGURES = 5, MOST = 20;

const EPS_TAGS = ["us-gaap:EarningsPerShareBasic", "us-gaap:EarningsPerShareDiluted", "us-gaap:EarningsPerShareBasicAndDiluted", "ifrs-full:BasicEarningsLossPerShare", "ifrs-full:DilutedEarningsLossPerShare"];
const PROFIT_TAGS = ["us-gaap:NetIncomeLoss", "us-gaap:ProfitLoss", "ifrs-full:ProfitLossAttributableToOwnersOfParent", "ifrs-full:ProfitLoss"];
const SHARES_TAGS = ["us-gaap:WeightedAverageNumberOfSharesOutstandingBasic", "us-gaap:WeightedAverageNumberOfDilutedSharesOutstanding", "us-gaap:WeightedAverageNumberOfShareOutstandingBasicAndDiluted",
  "ifrs-full:WeightedAverageShares", "ifrs-full:AdjustedWeightedAverageShares"];

const period = (f: Fact) => `${f.start} ${f.end}`;
const isAbout = (x: number, y: number) => Math.abs(x / y - 1) < 0.001;

/** How many of a report's figures are the same as in other reports, a thousand times as large, and a thousandth. */
interface Beside { same: number; large: number; small: number }

function besideOthers(lists: readonly Fact[][]): Map<string, Beside> {
  const seen = new Map<string, Beside>();
  for (const same of lists.flatMap((list) => [...Map.groupBy(list.filter((f) => f.accn && f.val !== 0 && !isProxy(f)), period).values()])) {
    for (const f of same) {
      const beside = seen.get(f.accn!) ?? { same: 0, large: 0, small: 0 }, times = same.filter((g) => g.accn !== f.accn).map((g) => f.val / g.val);
      seen.set(f.accn!, beside);
      if (times.some((x) => isAbout(x, 1))) beside.same++;
      if (times.some((x) => isAbout(x, TIMES))) beside.large++;
      if (times.some((x) => isAbout(x, 1 / TIMES))) beside.small++;
    }
  }
  return seen;
}

/** Whether a report's profit is so many times its earnings per share for all its shares, in each period that has the three. It tells which of two reports is the one that's off. */
function isOffInItself(data: CompanyFacts, accn: string, currency: string, times: number): boolean {
  const of = (tags: string[], unit: string) => tags.flatMap((tag) => filed(data, tag, unit)).filter((f) => f.accn === accn && f.val !== 0);
  const profits = of(PROFIT_TAGS, currency), shares = of(SHARES_TAGS, "shares");
  const told = of(EPS_TAGS, `${currency}/shares`).flatMap((eps) => {
    const profit = profits.find((f) => period(f) === period(eps)), count = shares.find((f) => period(f) === period(eps));
    return profit && count ? [Math.abs(profit.val / (eps.val * count.val)) / times] : [];
  });
  return told.length > 0 && told.every((x) => x > 0.5 && x < 2);
}

/**
 * A company's facts with such reports put right: what a report shares with others is a thousand times theirs, or
 * a thousandth, and its own earnings per share say the same. Those and the numbers of shares are left as filed.
 */
export function reportsAtScale(data: CompanyFacts, currency: string): CompanyFacts {
  const lists = ACCOUNTS.flatMap((names) => Object.values(data.facts?.[names] ?? {}).map(({ units }) => units[currency] ?? []));
  const off = new Map([...besideOthers(lists)].flatMap(([accn, { same, large, small }]) => {
    const times = large > small ? TIMES : 1 / TIMES, much = Math.max(large, small);
    return much >= FIGURES && much > MOST * same && isOffInItself(data, accn, currency, times) ? [[accn, times] as const] : [];
  }));
  if (!off.size) return data;
  const right = (f: Fact) => (off.has(f.accn ?? "") ? { ...f, val: Math.round(f.val / off.get(f.accn!)!) } : f);
  const facts = Object.entries(data.facts ?? {}).map(([names, tags]) => [names, !ACCOUNTS.includes(names) ? tags : Object.fromEntries(Object.entries(tags).map(([tag, { units }]) =>
    [tag, { units: Object.fromEntries(Object.entries(units).map(([unit, list]) => [unit, CURRENCY.test(unit) ? list.map(right) : list])) }]))]);
  return { facts: Object.fromEntries(facts) as CompanyFacts["facts"] };
}
