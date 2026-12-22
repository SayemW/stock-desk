// Industry groups, ranked by how strong their stocks have been.

export interface Member {
  symbol: string;
  /** The group's name; stocks without one are in no group. */
  industry: string;
  /** The stock's 12-month strength score before ranking; null if it can't be worked out. */
  score: number | null;
  /** False for stocks too small or thinly traded to speak for their group. */
  counts?: boolean;
}

export interface Group {
  name: string;
  /** The median score of the members that count. */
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

function median(sorted: number[]): number {
  const middle = sorted.length >> 1;
  return sorted.length % 2 ? sorted[middle]! : (sorted[middle - 1]! + sorted[middle]!) / 2;
}

export function rankGroups(members: readonly Member[]): Group[] {
  const groups = Map.groupBy(members.filter((m) => m.industry), (m) => m.industry);
  const scored = [...groups].flatMap(([name, list]) => {
    const sorted = [...list].sort((a, b) => (b.score ?? -Infinity) - (a.score ?? -Infinity) || a.symbol.localeCompare(b.symbol));
    const scores = leaders({ members: sorted } as Group).map((m) => m.score!);
    return scores.length < FEWEST ? [] : [{ name, score: median(scores), members: sorted }];
  });
  scored.sort((a, b) => b.score - a.score || a.name.localeCompare(b.name));
  return scored.map((g, i) => ({ ...g, rank: i + 1, of: scored.length }));
}
