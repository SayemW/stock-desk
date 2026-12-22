// Ranks the industry groups from the stored prices and companies, now and in the past.
import { allBars } from "./bulk.ts";
import { allCompanies } from "./companies.ts";
import { GROUP_SESSIONS } from "../shared/formulas.ts";
import { assignGroups } from "../shared/groupings.ts";
import { leaders, listingShares, rankGroups, type Group } from "../shared/groups.ts";
import { percentChange } from "../shared/series.ts";
import type { Bar, Company, IndustryView } from "../shared/types.ts";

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

/** The first and last day of the `GROUP_SESSIONS` up to `back` sessions ago. */
function span(index: readonly Bar[], back: number) {
  const last = index.length - 1 - back;
  return { from: index[last - GROUP_SESSIONS]?.time, to: index[last]?.time };
}

/** The return over those days; null without a price on both. */
function returned(bars: readonly Bar[], { from, to }: ReturnType<typeof span>): number | null {
  const now = bars.findLast((b) => b.time === to), before = now && bars.findLast((b) => b.time === from);
  return before ? now.close / before.close - 1 : null;
}

/** What the latest day did to the stock's price and its year's high and low. */
function latestDay(bars: readonly Bar[]): Day {
  const last = bars.at(-1)!, previous = bars.at(-2);
  const year = bars.slice(-252, -1);
  return {
    change: previous ? percentChange(last.close, previous.close) : null,
    high: year.length === 251 && year.every((b) => b.high < last.high),
    low: year.length === 251 && year.every((b) => b.low > last.low),
  };
}

/** The stock's size, and whether it speaks for its group. */
function standing(bars: readonly Bar[], shares: number | null) {
  const last = bars.at(-1), recent = bars.slice(-50);
  const traded = recent.reduce((sum, b) => sum + b.close * b.volume, 0) / (recent.length || 1);
  return { marketValue: shares && last ? shares * last.close : null, traded, counts: !!last && last.close >= PRICE && traded >= TRADED };
}

/** Collects the groups one stock at a time; `finish` puts the new ranking in place of the old. */
export function groupsBuilder(companies: ReadonlyMap<string, Company>, index: readonly Bar[]) {
  const spans = BACK.map((back) => span(index, back));
  const today = index.at(-1)?.time;
  const scored: (ReturnType<typeof standing> & { symbol: string; sic: string; scores: (number | null)[] })[] = [];
  const nextDays = new Map<string, Day>();
  return {
    /** Stocks without a company are in no group. */
    add(symbol: string, bars: readonly Bar[]) {
      const company = companies.get(symbol);
      if (!company) return;
      scored.push({ symbol, sic: company.sic, ...standing(bars, company.shares), scores: spans.map((days) => returned(bars, days)) });
      // A stock that hasn't traded on the latest day says nothing about it.
      if (bars.length && bars.at(-1)!.time === today) nextDays.set(symbol, latestDay(bars));
    },
    finish() {
      const nextIndustries = assignGroups(scored);
      // Only stocks with prices: a listing without any takes nothing from the other.
      const part = listingShares(scored.map((s) => companies.get(s.symbol)!));
      ranked = BACK.map((_, i) => rankGroups(scored.map(({ symbol, marketValue, counts, scores }) => ({
        symbol,
        industry: nextIndustries.get(symbol) ?? "",
        score: scores[i]!,
        size: marketValue === null ? null : marketValue * part.get(symbol)!,
        counts,
      }))));
      industries = nextIndustries;
      days = nextDays;
    },
  };
}

export async function buildGroups(symbols: string[], index: Bar[]): Promise<void> {
  const companies = new Map([...allCompanies(symbols)].map((c) => [c.symbol, c]));
  const builder = groupsBuilder(companies, index);
  let done = 0;
  for (const [symbol, bars] of allBars(companies.keys())) {
    builder.add(symbol, bars);
    // Let requests through between batches.
    if (++done % 50 === 0) await new Promise((r) => setImmediate(r));
  }
  builder.finish();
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
