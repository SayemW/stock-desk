// Losses per share that were filed without their minus: "net loss per share: 0.19" beside a loss of 30 million.
import { collect, type Value } from "./fact-values.ts";
import { sharesSince, type CompanyFacts } from "./facts.ts";
import type { Split } from "../shared/types.ts";

/** How far profit through shares may be from the earnings per share given for the same days: as a part of them, or in money of that time, as they're in whole cents. */
const PART = 0.1, CENT = 0.006;
/** So many of a company's figures at least have to be its profit through its shares, and most of them: another gives its investment income, which can be just as large as a loss by chance. */
const ENOUGH = 2;
/** The company's figures for the same days: at least two have to be there and none a gain, as the loss itself may be what was filed with the wrong sign, as at Santander Chile and at Covenant. */
const PROFITS = [
  "us-gaap:NetIncomeLossAvailableToCommonStockholdersDiluted", "us-gaap:NetIncomeLossAvailableToCommonStockholdersBasic", "us-gaap:NetIncomeLoss", "us-gaap:ProfitLoss",
  "us-gaap:IncomeLossFromContinuingOperations", "us-gaap:ComprehensiveIncomeNetOfTax",
  "us-gaap:IncomeLossFromContinuingOperationsBeforeIncomeTaxesExtraordinaryItemsNoncontrollingInterest",
  "us-gaap:IncomeLossFromContinuingOperationsBeforeIncomeTaxesMinorityInterestAndIncomeLossFromEquityMethodInvestments",
  "ifrs-full:ProfitLossAttributableToOwnersOfParent", "ifrs-full:ProfitLoss", "ifrs-full:ProfitLossBeforeTax", "ifrs-full:ComprehensiveIncome",
];

const period = (v: Value) => `${v.start} ${v.end}`;

/** `eps` with the minus put back where a figure is just as large as the loss a share in the same days. */
export function withMinus(eps: readonly Value[], data: CompanyFacts, splits: readonly Split[], currency: string, tags: { income: string[]; shares: string[] }): Value[] {
  const profits = new Map(collect(data, tags.income, currency, null).map((v) => [period(v), v.val]));
  if (!eps.some((v) => v.val > 0 && profits.get(period(v))! < 0)) return [...eps];
  // Dividing by the ratio, as for amounts per share, is the wrong way round for a count.
  const counts = new Map(collect(data, tags.shares, "shares", splits.map((s) => ({ ...s, ratio: 1 / s.ratio }))).filter((v) => v.val > 0).map((v) => [period(v), v.val]));
  const told = eps.flatMap((v) => {
    const profit = profits.get(period(v)), count = counts.get(period(v));
    return v.val !== 0 && profit && count ? [{ v, profit, fits: Math.abs(Math.abs(profit / count) - Math.abs(v.val)) <= Math.max(CENT / sharesSince(splits, v.end), PART * Math.abs(v.val)) }] : [];
  });
  const fitting = told.filter((t) => t.fits);
  if (fitting.length < ENOUGH || fitting.length <= told.length / 2) return [...eps];
  const all = Map.groupBy(PROFITS.flatMap((tag) => collect(data, [tag], currency, null)), period);
  const isLoss = (v: Value) => (all.get(period(v)) ?? []).length > 1 && all.get(period(v))!.every((o) => o.val < 0);
  const losses = new Set(fitting.filter((t) => t.v.val > 0 && t.profit < 0 && isLoss(t.v)).map((t) => t.v));
  // A total that stays a plus beside one from the same first day that was turned gives no quarter by taking one from the other.
  const turned = new Set([...losses].map((v) => v.start));
  const unsure = (v: Value) => v.val > 0 && turned.has(v.start) && !(profits.get(period(v))! > 0);
  return eps.map((v) => (losses.has(v) ? { ...v, val: -v.val } : unsure(v) ? { ...v, apart: true } : v));
}
