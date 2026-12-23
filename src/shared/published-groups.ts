// The industry groups' ranks as the day's build publishes them: names and places, and nothing of a price.

/** Where a stock's group stands. */
export interface Standing {
  /** The group's name. */
  name: string;
  /** Missing for a group too small to be ranked. */
  group?: {
    /** 1 is the strongest of `of` groups. */
    rank: number;
    of: number;
    /** How many stocks are in it. */
    stocks: number;
    /** The return of its index over 6 months; null where that isn't known, as it isn't published. */
    score: number | null;
  };
  /** Its rank three months ago. */
  rankBefore: number | null;
}

export interface PublishedGroups {
  groups: { name: string; rank: number | null; before: number | null }[];
  /** For each stock in a group the place of that group in `groups`. */
  of: Record<string, number>;
}

/** Field by field, so that nothing else gets into a public file. */
export function toPublish(standings: ReadonlyMap<string, Standing>): PublishedGroups {
  const found = new Map([...standings.values()].map((s) => [s.name, { name: s.name, rank: s.group?.rank ?? null, before: s.rankBefore }]));
  const groups = [...found.values()].sort((a, b) => (a.rank ?? Infinity) - (b.rank ?? Infinity) || a.name.localeCompare(b.name));
  const places = new Map(groups.map((g, i) => [g.name, i]));
  return { groups, of: Object.fromEntries([...standings].map(([symbol, { name }]) => [symbol, places.get(name)!])) };
}

const isPlace = (value: unknown) => value === null || (Number.isInteger(value) && (value as number) > 0);

/** What a build published; undefined for one from before there were any, or in another form. */
export function readPublished(input: unknown): Map<string, Standing> | undefined {
  const { groups, of } = (input ?? {}) as Partial<PublishedGroups>;
  if (!Array.isArray(groups) || !groups.length || typeof of !== "object" || of === null) return undefined;
  if (!groups.every((g) => typeof g?.name === "string" && isPlace(g.rank) && isPlace(g.before))) return undefined;
  const stocks = Object.entries(of), counts = new Map<number, number>();
  if (!stocks.every(([, place]) => Number.isInteger(place) && groups[place])) return undefined;
  for (const [, place] of stocks) counts.set(place, (counts.get(place) ?? 0) + 1);
  const ranked = groups.filter((g) => g.rank !== null).length;
  const standings = groups.map(({ name, rank, before }, i): Standing => ({
    name, rankBefore: before, ...(rank !== null && { group: { rank, of: ranked, stocks: counts.get(i) ?? 0, score: null } }),
  }));
  return new Map(stocks.map(([symbol, place]) => [symbol, standings[place]!]));
}
