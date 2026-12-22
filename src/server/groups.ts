// Ranks the industry groups from the stored prices and companies, now and in the past.
import { allBars } from "./bulk.ts";
import { allCompanies } from "./companies.ts";
import { GROUP_SESSIONS } from "../shared/formulas.ts";
import { assignGroups } from "../shared/groupings.ts";
import { leaders, listingShares, rankGroups, type Group } from "../shared/groups.ts";
import { percentChange } from "../shared/series.ts";
import type { Bar, IndustryView } from "../shared/types.ts";

/** Sessions back: now, a week ago and three months ago. */
const BACK = [0, 5, 63];

interface Day {
  change: number | null;
  high: boolean;
  low: boolean;
}

let ranked: Group[][] = BACK.map(() => []);
let industries = new Map<string, string>();
let days = new Map<string, Day>();

/** A stock speaks for its group from this price and this much traded a day, in US dollars. */
const PRICE = 5;
const TRADED = 2e6;

/** The return over the last `GROUP_SESSIONS` up to the index's last day; null without a price on both days. */
function sixMonths(bars: Bar[], index: Bar[]): number | null {
  const [from, to] = [index.at(-1 - GROUP_SESSIONS)?.time, index.at(-1)?.time];
  const before = bars.findLast((b) => b.time === from), now = bars.findLast((b) => b.time === to);
  return before && now ? now.close / before.close - 1 : null;
}

export async function buildGroups(symbols: string[], index: Bar[]): Promise<void> {
  const companies = new Map([...allCompanies(symbols)].map((c) => [c.symbol, c]));
  const scored: { symbol: string; sic: string; marketValue: number | null; traded: number; counts: boolean; scores: (number | null)[] }[] = [];
  const nextDays = new Map<string, Day>();
  let done = 0;
  for (const [symbol, bars] of allBars(companies.keys())) {
    const { sic, shares } = companies.get(symbol)!;
    const last = bars.at(-1);
    const previous = bars.at(-2);
    const recent = bars.slice(-50);
    const traded = recent.reduce((sum, b) => sum + b.close * b.volume, 0) / (recent.length || 1);
    scored.push({
      symbol,
      sic,
      marketValue: shares && last ? shares * last.close : null,
      traded,
      counts: !!last && last.close >= PRICE && traded >= TRADED,
      scores: BACK.map((back) => sixMonths(bars, index.slice(0, index.length - back))),
    });
    // A stock that hasn't traded on the latest day says nothing about it.
    if (last && last.time === index.at(-1)?.time) {
      const year = bars.slice(-252, -1);
      nextDays.set(symbol, {
        change: previous ? percentChange(last.close, previous.close) : null,
        high: year.length === 251 && year.every((b) => b.high < last.high),
        low: year.length === 251 && year.every((b) => b.low > last.low),
      });
    }
    // Let requests through between batches.
    if (++done % 50 === 0) await new Promise((r) => setImmediate(r));
  }
  const nextIndustries = assignGroups(scored);
  // Only stocks with prices: a listing without any takes nothing from the other.
  const part = listingShares(scored.map((s) => companies.get(s.symbol)!));
  const members = BACK.map((_, i) =>
    scored.map((c) => ({ symbol: c.symbol, industry: nextIndustries.get(c.symbol) ?? "", score: c.scores[i]!, size: c.marketValue === null ? null : c.marketValue * part.get(c.symbol)!, counts: c.counts })),
  );
  ranked = members.map(rankGroups);
  industries = nextIndustries;
  days = nextDays;
}

/** Today's groups, strongest first; empty until they're built. */
export function currentGroups(): readonly Group[] {
  return ranked[0]!;
}

/** Null when the stock's industry isn't known. */
export function industryOf(symbol: string): IndustryView | null {
  const name = industries.get(symbol);
  if (!name) return null;
  const [now, weekAgo, quarterAgo] = ranked.map((groups) => groups.find((g) => g.name === name));
  const all = [...industries].filter(([, industry]) => industry === name).map(([s]) => s);
  const today = all.flatMap((s) => days.get(s) ?? []);
  const changes = today.flatMap((d) => (d.change === null ? [] : [d.change])).sort((a, b) => a - b);
  const rated = now ? leaders(now).map((m) => m.symbol) : [];
  const place = rated.indexOf(symbol);
  return {
    name,
    rank: now?.rank ?? null,
    weekAgo: weekAgo?.rank ?? null,
    quarterAgo: quarterAgo?.rank ?? null,
    of: ranked[0]![0]?.of ?? 0,
    size: all.length,
    change: changes.length ? (changes[(changes.length - 1) >> 1]! + changes[changes.length >> 1]!) / 2 : null,
    newHighs: today.filter((d) => d.high).length,
    newLows: today.filter((d) => d.low).length,
    place: place < 0 ? null : place + 1,
    rated: rated.length,
    strongest: rated.slice(0, 8),
  };
}

/** Every ranked group, strongest first. */
export function groupTable() {
  return currentGroups().map((g) => ({ rank: g.rank, name: g.name, stocks: g.members.length, strongest: leaders(g)[0]!.symbol }));
}

/** Each grouped stock's group, with its rank now and three months ago. */
export function standings() {
  const before = new Map(ranked[2]?.map((g) => [g.name, g.rank]));
  const groups = new Map(ranked[0]!.map((g) => [g.name, g]));
  return new Map([...industries].map(([symbol, name]) => {
    const group = groups.get(name);
    return [symbol, { name, group, rankBefore: before.get(name) ?? null }];
  }));
}
