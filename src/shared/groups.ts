// Industry groups, ranked by how strong their stocks have been.

export interface Member {
  symbol: string;
  /** The group's name; stocks without one are in no group. */
  industry: string;
  /** The stock's return over 6 months; null if it can't be worked out. */
  score: number | null;
  /** The company's market value, by which it counts in its group; null if unknown. */
  size?: number | null;
  /** False for stocks too small or thinly traded to speak for their group. */
  counts?: boolean;
}

export interface Group {
  name: string;
  /** The return of the members that count, weighted by their size. */
  score: number;
  /** 1 is the strongest of `of` groups. */
  rank: number;
  of: number;
  /** Every stock in the group: strongest first, those without a score last. */
  members: Member[];
}

/** Fewer scored stocks than this say too little about an industry. */
const FEWEST = 3;

/** Its members that can speak for it, strongest first. */
export function leaders(group: Group): Member[] {
  return group.members.filter((m) => m.score !== null && m.counts !== false);
}

/** No stock is more than this much of its group's score, so that one company isn't the group. */
const MOST = 0.25;

/**
 * Each listing's share of its company: two share classes, which have the same industry and share
 * count in the filings, must not count the company twice.
 */
export function listingShares<T extends { symbol: string; sic: string; shares: number | null }>(companies: readonly T[]): Map<string, number> {
  const key = (c: T) => (c.shares ? `${c.sic} ${c.shares}` : c.symbol);
  const listings = Map.groupBy(companies, key);
  return new Map(companies.map((c) => [c.symbol, 1 / listings.get(key(c))!.length]));
}

/** The members' scores weighted by size, the largest cut down to `MOST` where there are enough others. */
function weighted(members: readonly Member[]): number {
  const known = members.flatMap((m) => m.size ?? []).sort((a, b) => a - b);
  // A company of unknown size counts as a middling one of its group.
  let weights = members.map((m) => m.size ?? known[known.length >> 1] ?? 1);
  // With fewer than four, a quarter each can't add up to the whole.
  const most = Math.max(MOST, 1 / members.length);
  for (;;) {
    const total = weights.reduce((sum, w) => sum + w, 0);
    if (weights.every((w) => w <= most * total * 1.000001)) {
      return members.reduce((sum, m, i) => sum + m.score! * weights[i]!, 0) / total;
    }
    weights = weights.map((w) => Math.min(w, most * total));
  }
}

export function rankGroups(members: readonly Member[]): Group[] {
  const groups = Map.groupBy(members.filter((m) => m.industry), (m) => m.industry);
  const scored = [...groups].flatMap(([name, list]) => {
    const sorted = [...list].sort((a, b) => (b.score ?? -Infinity) - (a.score ?? -Infinity) || a.symbol.localeCompare(b.symbol));
    const counting = leaders({ members: sorted } as Group);
    return counting.length < FEWEST ? [] : [{ name, score: weighted(counting), members: sorted }];
  });
  scored.sort((a, b) => b.score - a.score || a.name.localeCompare(b.name));
  return scored.map((g, i) => ({ ...g, rank: i + 1, of: scored.length }));
}
