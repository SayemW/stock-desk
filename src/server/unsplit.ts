// Figures per share that a report after a split repeats as they were before it, by mistake.
import type { Fact } from "./facts.ts";
import type { Split } from "../shared/types.ts";

/**
 * Filed so many days before a split, a figure can't have it in it yet. Filed shortly before, it often has,
 * and then it's right that a later report gives the same.
 */
export const TOO_EARLY = 180;
/** Closer than this, in dollars a share, cents rounded can be the same before and after. */
const CENTS = 0.02;

const period = (f: Fact) => `${f.start} ${f.end}`;
export const daysBefore = (day: string, days: number) => new Date(Date.parse(day) - days * 86_400_000).toISOString().slice(0, 10);

function repeatsOf(facts: Fact[], { date, ratio }: Split): Fact[] {
  const early = Map.groupBy(facts.filter((f) => f.filed <= daysBefore(date, TOO_EARLY)), period);
  const later = facts.filter((f) => f.filed > date && early.has(period(f)));
  const before = (f: Fact) => early.get(period(f))!;
  // Yahoo's split is only believed over a report where the company put other figures on the new shares.
  const put = (f: Fact) => before(f).some((g) => Math.abs(f.val - g.val) > CENTS && Math.abs(f.val - g.val / ratio) <= CENTS / 2);
  if (!later.some(put)) return [];
  return later.filter((f) => !put(f) && before(f).some((g) => g.val === f.val && Math.abs(f.val - f.val / ratio) > CENTS));
}

/** Without those repeats, so that what was filed before the split counts. */
export function withoutUnsplit(facts: Fact[], splits: readonly Split[]): Fact[] {
  const slips = new Set(splits.flatMap((s) => repeatsOf(facts, s)));
  return slips.size ? facts.filter((f) => !slips.has(f)) : facts;
}
