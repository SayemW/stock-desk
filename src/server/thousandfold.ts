// Figures per share filed many times too large: -60 where the loss was 6 cents a share, in thousandths, cents or millionths.
import { filed, sharesSince, type CompanyFacts, type Fact } from "./facts.ts";
import type { Split } from "../shared/types.ts";

const PROFIT_TAGS = ["us-gaap:NetIncomeLossAvailableToCommonStockholdersDiluted", "us-gaap:NetIncomeLossAvailableToCommonStockholdersBasic", "us-gaap:NetIncomeLoss", "us-gaap:ProfitLoss",
  "ifrs-full:ProfitLossAttributableToOwnersOfParent", "ifrs-full:ProfitLoss"];
const AVERAGE_TAGS = ["us-gaap:WeightedAverageNumberOfDilutedSharesOutstanding", "us-gaap:WeightedAverageNumberOfShareOutstandingBasicAndDiluted",
  "us-gaap:WeightedAverageNumberOfSharesOutstandingBasic", "ifrs-full:AdjustedWeightedAverageShares", "ifrs-full:WeightedAverageShares"];

const period = (f: Fact) => `${f.start} ${f.end}`;
/** Whole cents a thousand times over are tens of dollars. */
const isSuspect = (f: Fact) => Math.abs(f.val) >= 10 && Math.abs(f.val % 10) < 1e-6;
/** The cents are rounded, and the profit for common shares can be less than the whole. */
const isAbout = (x: number, times: number) => x > times / 2 && x < times * 2;

/** How many times too large a figure is: 1 where it's right, null where nothing tells. */
type Times = number | null;

/** By the profit and the average number of shares for the same period in the same report. */
function byProfit(data: CompanyFacts, f: Fact, currency: string): Times {
  const same = (tags: string[], unit: string) => tags.flatMap((tag) => filed(data, tag, unit)).find((g) => g.accn === f.accn && period(g) === period(f) && g.val !== 0)?.val;
  const profit = same(PROFIT_TAGS, currency), shares = same(AVERAGE_TAGS, "shares");
  if (!profit || !shares) return null;
  const times = Math.abs((f.val * shares) / profit), found = [1, 100, 1000, 1e6].find((x) => isAbout(times, x)) ?? null;
  // Whole cents a million times over are tens of thousands. A smaller one is a thousandfold, beside a number of shares that is too.
  return found === 1e6 && f.val % 10_000 !== 0 ? 1000 : found;
}

/** By another report's figure for the same period, unless the shares were put together by as much between the two. */
function byOthers(facts: Fact[], f: Fact, splits: readonly Split[]): Times {
  const other = facts.find((g) => period(g) === period(f) && Math.abs(g.val * 1000 - f.val) < 1e-6);
  return other && !isAbout(sharesSince(splits, f.filed) / sharesSince(splits, other.filed), 1000) ? 1000 : null;
}

/** Whether a figure divided so lies nearer to the company's others than as it was filed. The profit or the number of shares can be the one that's wrong. */
function fits(f: Fact, times: number, others: readonly number[]): boolean {
  const usual = others[Math.floor(others.length / 2)];
  const off = (x: number) => Math.abs(Math.log(Math.abs(x) / usual!));
  return usual !== undefined && off(f.val / times) < off(f.val);
}

/** With such figures put right. Where nothing tells, what the rest of the same report shows counts, if that's the same all through. */
export function atScale(data: CompanyFacts, facts: Fact[], currency: string, splits: readonly Split[]): Fact[] {
  const suspects = facts.filter(isSuspect);
  if (!suspects.length) return facts;
  const others = facts.filter((f) => !isSuspect(f) && f.val !== 0).map((f) => Math.abs(f.val)).sort((a, b) => a - b);
  const known = suspects.map((f) => {
    const shown = byOthers(facts, f, splits), times = byProfit(data, f, currency) ?? shown;
    return { f, times, isSure: times !== null && times !== 1 && (shown !== null || fits(f, times, others)) };
  });
  const divisors = new Map(known.map(({ f, times, isSure }) => {
    const report = known.filter((k) => k.f.accn === f.accn && k.times !== null), first = report.find((k) => k.isSure)?.times;
    // A cent filed as 10 can lie as near to the others as 10 does: then the report's other slips tell.
    const isLikeRest = first && report.every((k) => k.times === first);
    return [f, isSure ? times! : isLikeRest ? first : 1];
  }));
  return facts.map((f) => ((divisors.get(f) ?? 1) === 1 ? f : { ...f, val: f.val / divisors.get(f)! }));
}
