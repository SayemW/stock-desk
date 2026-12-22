// Industry groups, ranked by how strong their stocks have been.

export interface Member {
  symbol: string;
  /** The group's name; stocks without one are in no group. */
  industry: string;
  /** The stock's return over 6 months; null if it can't be worked out. */
  score: number | null;
  /** False for stocks too small or thinly traded to be one of its strongest. */
  counts?: boolean;
}

export interface Group {
  name: string;
  /** The return of its index over 6 months. */
  score: number;
  /** 1 is the strongest of `of` groups. */
  rank: number;
  of: number;
  /** Every stock in the group: strongest first, those without a score last. */
  members: Member[];
}

/** Its members that count, strongest first. */
export function leaders({ members }: Pick<Group, "members">) {
  return members.filter((m): m is Member & { score: number } => m.score !== null && m.counts !== false);
}

/**
 * How many of a listing's shares one share in its company's count is worth, for classes with a fixed
 * rate between them. Berkshire counts in class A shares, each worth 1,500 of class B:
 * https://www.sec.gov/Archives/edgar/data/1067983/000119312526452412/brka-20260930.htm
 */
export const WORTH: ReadonlyMap<string, number> = new Map([["BRK.A", 1], ["BRK.B", 1500]]);

/**
 * Each listing's share of its company: two share classes, which have the same industry and share
 * count in the filings, must not count the company twice.
 */
export function listingShares<T extends { symbol: string; sic: string; shares: number | null }>(companies: readonly T[]): Map<string, number> {
  const key = (c: T) => (c.shares ? `${c.sic} ${c.shares / (WORTH.get(c.symbol) ?? 1)}` : c.symbol);
  const listings = Map.groupBy(companies, key);
  return new Map(companies.map((c) => [c.symbol, 1 / listings.get(key(c))!.length]));
}

/** The groups in the order given, strongest first, with their members. */
export function rankGroups(members: readonly Member[], order: readonly Pick<Group, "name" | "score">[]): Group[] {
  const groups = Map.groupBy(members, (m) => m.industry);
  return order.map(({ name, score }, i) => ({
    name, score, rank: i + 1, of: order.length,
    members: (groups.get(name) ?? []).sort((a, b) => (b.score ?? -Infinity) - (a.score ?? -Infinity) || a.symbol.localeCompare(b.symbol)),
  }));
}
