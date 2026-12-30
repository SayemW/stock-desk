// Whether a filed number of shares can stand for the shares there are now. A market value of nothing beats a wrong one.
import type { Company, ShareCount, Split } from "./types.ts";

/**
 * With fewer shares in public hands than this no American exchange keeps a stock: the lowest limit is that of NYSE American
 * (Company Guide 1003(b)); Nasdaq has 500,000 and NYSE 600,000. Less is what a company was founded with, as 1 or 100.
 */
export const FEWEST = 200_000;

/** Each count with the day of the next reverse split: most such companies sell new shares around it, and the old number divided by it was over a quarter off for more than half of them. */
export function untilSplit(company: Company, splits: readonly Split[]): Company {
  const ended = (count: ShareCount): ShareCount => {
    const until = splits.filter((s) => s.ratio < 1 && s.date > count.from).map((s) => s.date).sort()[0];
    return until ? { ...count, until } : count;
  };
  return company.counts?.length && splits.length ? { ...company, counts: company.counts.map(ended) } : company;
}

/** The latest count, if it still holds on `day`; else null. One from before a reverse split is on the shares of after it, so it can't be held against the limit. */
export function sharesNow({ counts, shares }: Pick<Company, "counts" | "shares">, day: string): number | null {
  const last = counts?.at(-1);
  if (!last) return shares;
  return (last.until ? last.until > day : last.shares >= FEWEST) ? last.shares : null;
}
