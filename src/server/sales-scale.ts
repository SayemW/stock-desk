// Lines of sales on one footing before they're compared: figures filed a thousand times too small or too large, and zeros.
import { collect, days, type Value } from "./fact-values.ts";
import { credible, type CompanyFacts } from "./facts.ts";

/** What sales can be held against: they're spent or kept, so the largest of these is seldom far below them. */
const COSTS = ["CostsAndExpenses", "CostOfRevenue", "CostOfGoodsAndServicesSold", "OperatingExpenses", "GrossProfit", "NoninterestExpense"], BESIDE_SALES = [...COSTS, "NetIncomeLoss", "ProfitLoss"];

const periodOf = (v: Value) => `${v.start} ${v.end}`;

function largestBeside(data: CompanyFacts, currency: string, tags = BESIDE_SALES): Map<string, number> {
  const largest = new Map<string, number>();
  for (const v of tags.flatMap((tag) => collect(data, [`us-gaap:${tag}`], currency, null))) largest.set(periodOf(v), Math.max(largest.get(periodOf(v)) ?? 0, Math.abs(v.val)));
  return largest;
}

/** Two lines this many times apart for the same days aren't both sales of the whole company: one is a slip or a small part. */
const FAR_APART = 20;

/**
 * The first line that has each period, unless the same report gives another one that far from it for the same days, and
 * that one is nearer to what the company spent or kept in them. In a later report alone, the small one can be right: the
 * company without what it sold. Profit alone is often a small part of what comes in: beside no costs, the smaller figure
 * counts only where the larger is as far from the profit too.
 */
export function nearerToCosts(lines: readonly (readonly Value[])[], tags: readonly string[], data: CompanyFacts, currency: string): Value[] {
  const beside = largestBeside(data, currency), costs = largestBeside(data, currency, COSTS), facts = Map.groupBy(credible(data, tags, currency).flat(), (f) => `${f.start} ${f.end}`);
  const reportsWith = (v: Value) => facts.get(periodOf(v))?.flatMap((f) => (f.val === v.val && f.accn ? [f.accn] : [])) ?? [];
  return [...Map.groupBy(lines.flat(), periodOf)].map(([period, all]) => {
    const [first] = all as [Value], measure = beside.get(period);
    if (!measure || first.val <= 0) return first;
    const off = (v: Value) => Math.abs(Math.log(v.val / measure));
    const isTooLarge = costs.has(period) || first.val >= FAR_APART * measure;
    const others = all.filter((v) => v.val > 0 && (v.val > first.val || isTooLarge) && Math.max(v.val / first.val, first.val / v.val) >= FAR_APART && reportsWith(v).some((accn) => reportsWith(first).includes(accn)));
    return others.reduce((best, v) => (off(v) < off(best) ? v : best), first);
  });
}

/** So many other periods of a line say how large its figures are. */
const ENOUGH = 3;
const isThousandfold = (much: number, little: number) => Math.abs(much / little - 1000) < 1;

/** A report filed again wholly in thousands, or a thousand times too large: of the two figures under one name, the one that is nearer to the line's other periods. */
function asElsewhere(line: readonly Value[], data: CompanyFacts, tag: string, currency: string): Value[] {
  const filed = Map.groupBy(credible(data, [tag], currency).flat(), (f) => `${f.start} ${f.end}`);
  const aDay = (v: Value) => Math.abs(v.val) / Math.max(1, days(v.start, v.end));
  return line.map((v) => {
    const twin = v.val > 0 && filed.get(periodOf(v))?.find((f) => isThousandfold(f.val, v.val) || isThousandfold(v.val, f.val));
    const others = twin ? line.filter((o) => o !== v && o.val !== 0).map(aDay).sort((a, b) => a - b) : [];
    if (!twin || others.length < ENOUGH) return v;
    const usual = others[Math.floor(others.length / 2)]!, other = { ...v, val: twin.val }, far = (x: Value) => Math.abs(Math.log(aDay(x) / usual));
    return far(other) < far(v) ? other : v;
  });
}

/**
 * Where two lines give the same figure for the same days, one a thousand times the other, both take the one that
 * is nearer to costs and profit; where the company gives none of those, the larger. A zero goes where another line
 * has sales.
 */
export function onOneScale(tags: readonly string[], data: CompanyFacts, currency: string): Value[][] {
  const lines = tags.map((tag) => asElsewhere(collect(data, [tag], currency, null), data, tag, currency));
  const beside = largestBeside(data, currency), of = Map.groupBy(lines.flat(), periodOf);
  const right = (v: Value): Value[] => {
    const all = of.get(periodOf(v))!.map((x) => x.val), measure = beside.get(periodOf(v));
    if (v.val === 0) return all.some((val) => val > 0) ? [] : [v];
    const twin = all.find((val) => isThousandfold(val, v.val) || isThousandfold(v.val, val));
    if (twin === undefined) return [v];
    const [little, much] = Math.abs(v.val) < Math.abs(twin) ? [v.val, twin] : [twin, v.val];
    return [{ ...v, val: measure && measure * measure < little * much ? little : much }];
  };
  return lines.map((line) => line.flatMap(right));
}
