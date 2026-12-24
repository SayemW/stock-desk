// Lines of sales on one footing before they're compared: figures filed a thousand times too small or too large, and zeros.
import { collect, type Value } from "./fact-values.ts";
import type { CompanyFacts } from "./facts.ts";

/** What sales can be held against: they're spent or kept, so the largest of these is seldom far below them. */
const BESIDE_SALES = ["CostsAndExpenses", "CostOfRevenue", "CostOfGoodsAndServicesSold", "OperatingExpenses", "GrossProfit", "NoninterestExpense", "NetIncomeLoss", "ProfitLoss"];

const periodOf = (v: Value) => `${v.start} ${v.end}`;

function largestBeside(data: CompanyFacts, currency: string): Map<string, number> {
  const largest = new Map<string, number>();
  for (const v of BESIDE_SALES.flatMap((tag) => collect(data, [`us-gaap:${tag}`], currency, null))) largest.set(periodOf(v), Math.max(largest.get(periodOf(v)) ?? 0, Math.abs(v.val)));
  return largest;
}

/**
 * Where two lines give the same figure for the same days, one a thousand times the other, both take the one that
 * is nearer to costs and profit; where the company gives none of those, the larger. A zero goes where another line
 * has sales.
 */
export function onOneScale(lines: readonly Value[][], data: CompanyFacts, currency: string): Value[][] {
  const beside = largestBeside(data, currency), of = Map.groupBy(lines.flat(), periodOf);
  const right = (v: Value): Value[] => {
    const all = of.get(periodOf(v))!.map((x) => x.val), measure = beside.get(periodOf(v));
    if (v.val === 0) return all.some((val) => val > 0) ? [] : [v];
    const twin = all.find((val) => Math.abs(val / v.val - 1000) < 1 || Math.abs(v.val / val - 1000) < 1);
    if (twin === undefined) return [v];
    const [little, much] = Math.abs(v.val) < Math.abs(twin) ? [v.val, twin] : [twin, v.val];
    return [{ ...v, val: measure && measure * measure < little * much ? little : much }];
  };
  return lines.map((line) => line.flatMap(right));
}
