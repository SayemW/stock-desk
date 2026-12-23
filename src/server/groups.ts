// Ranks the industry groups from the stored prices and companies, now and in the past.
import { allCompanies } from "./companies.ts";
import { HttpError } from "./fetch.ts";
import { readPrices } from "./pass.ts";
import { allSymbols } from "./symbols.ts";
import { countsOf } from "../shared/eps-estimate.ts";
import { GROUP_SESSIONS, STRENGTH } from "../shared/formulas.ts";
import { groupIndexes, indexChange, strongestGroups, type GroupIndex, type Holding } from "../shared/group-index.ts";
import { assignGroups } from "../shared/groupings.ts";
import { listingShares, rankGroups, type Group } from "../shared/groups.ts";
import { groupSymbol, type GroupRow } from "../shared/industry.ts";
import type { Standing } from "../shared/published-groups.ts";
import { sectorOf } from "../shared/sectors.ts";
import { yearExtremes } from "../shared/series.ts";
import { hasVolume } from "../shared/volume.ts";
import { onDays } from "../shared/strength.ts";
import type { Bar, Company, SymbolInfo } from "../shared/types.ts";

/** Sessions back: a week and three months. */
const BACK = [5, 63];
/** How many days the indexes need for the strength three months ago, and for the change since the year began. */
const DAYS = Math.max(1 + STRENGTH.months6.at(-1)![0] + BACK.at(-1)!, 254);

export const receiptsOf = (stocks: readonly SymbolInfo[]) => new Set(stocks.filter((s) => s.receipt).map((s) => s.symbol));

let ranked: Group[] = [];
/** The groups' ranks at each of `BACK`. */
let before: Map<string, number>[] = BACK.map(() => new Map());
let industries = new Map<string, string>();
/** Every group, those too small to rank last. */
let rows: GroupRow[] = [];
let day: string | null = null;
/** For each stock of a known size, the part of its company that the listing stands for. */
let parts: ReadonlyMap<string, number> = new Map();

/** The stock's size, and what is traded of it a day, in US dollars. */
function sizeOf(bars: readonly Bar[], shares: number | null) {
  const last = bars.at(-1), recent = bars.slice(-50).filter(hasVolume);
  const traded = recent.reduce((sum, b) => sum + b.close * b.volume, 0) / (recent.length || 1);
  return { marketValue: shares && last ? shares * last.close : null, traded };
}

/** What the ranking and the group's index say of it, once those are in place. */
function groupFigures(name: string, index: GroupIndex | undefined, calendar: readonly string[]) {
  const rank = ranked.find((g) => g.name === name)?.rank ?? null, last = calendar.length - 1;
  const [weekAgo, quarterAgo] = before.map((ranks) => ranks.get(name) ?? null);
  const change = (from: number) => (index ? indexChange(index, from, last) : null);
  return {
    symbol: groupSymbol(name), name, sector: sectorOf(name), rank,
    weekAgo: weekAgo!, quarterAgo: quarterAgo!,
    change: change(last - 1), halfYearChange: change(last - GROUP_SESSIONS),
    yearChange: change(calendar.findLastIndex((day) => day.slice(0, 4) < calendar[last]!.slice(0, 4))),
  };
}

/**
 * Collects the groups one stock at a time; `finish` puts the new ranking in place of the old.
 * `receipts` are the listings that stand for some other number of shares: their size isn't known.
 */
export function groupsBuilder(companies: ReadonlyMap<string, Company>, index: readonly { time: string }[], receipts: ReadonlySet<string>) {
  const calendar = index.slice(-DAYS).map((b) => b.time);
  const days = new Map(calendar.map((day, i) => [day, i]));
  const last = calendar.length - 1, then = Math.max(0, last - GROUP_SESSIONS);
  const stocks: (ReturnType<typeof sizeOf> & Pick<Holding, "close" | "first"> & { symbol: string; sic: string; score: number | null })[] = [];
  const extremes = new Map<string, ReturnType<typeof yearExtremes>>();
  return {
    /** Stocks without a company are in no group. */
    add(symbol: string, bars: readonly Bar[]) {
      const company = companies.get(symbol), own = company && onDays(bars, days);
      if (!own) return;
      const { close, first } = own;
      stocks.push({ symbol, sic: company.sic, close, first, ...sizeOf(bars, receipts.has(symbol) ? null : company.shares), score: first > then ? null : close[last]! / close[then]! - 1 });
      // A stock that hasn't traded on the latest day says nothing about it.
      if (bars.at(-1)!.time === calendar[last]) extremes.set(symbol, yearExtremes(bars));
    },
    finish() {
      const nextIndustries = assignGroups(stocks);
      const industry = (symbol: string) => nextIndustries.get(symbol) ?? "";
      // Only stocks with prices: a listing without any takes nothing from the other.
      const part = listingShares(stocks.map((s) => companies.get(s.symbol)!));
      const indexes = groupIndexes(stocks.map(({ symbol, close, first }) => {
        return { industry: industry(symbol), close, first, counts: receipts.has(symbol) ? [] : countsOf(companies.get(symbol)!), part: part.get(symbol)! };
      }), calendar);
      const order = strongestGroups(indexes, last).map((name) => {
        const { value } = indexes.get(name)!;
        return { name, score: value[last]! / value[then]! - 1 };
      });
      ranked = rankGroups(stocks.map(({ symbol, score }) => ({ symbol, industry: industry(symbol), score })), order);
      before = BACK.map((back) => new Map(strongestGroups(indexes, last - back).map((name, i) => [name, i + 1])));
      industries = nextIndustries;
      day = calendar[last] ?? null;
      parts = new Map([...part].filter(([symbol]) => !receipts.has(symbol)));
      const together = Map.groupBy(stocks.filter((s) => industry(s.symbol)), (s) => industry(s.symbol));
      rows = [...together].map(([name, members]) => {
        const known = members.filter((s) => s.marketValue !== null), days = members.flatMap((s) => extremes.get(s.symbol) ?? []);
        return {
          ...groupFigures(name, indexes.get(name), calendar), stocks: members.length,
          marketValue: known.length ? known.reduce((sum, s) => sum + s.marketValue! * part.get(s.symbol)!, 0) : null,
          newHighs: days.filter((d) => d.high).length, newLows: days.filter((d) => d.low).length,
        };
      }).sort((a, b) => (a.rank ?? Infinity) - (b.rank ?? Infinity) || a.name.localeCompare(b.name));
    },
  };
}

export async function buildGroups(symbols: string[], index: Bar[]): Promise<void> {
  const companies = new Map([...allCompanies(symbols)].map((c) => [c.symbol, c]));
  const builder = groupsBuilder(companies, index, receiptsOf(await allSymbols()));
  await readPrices(companies.keys(), [builder]);
  builder.finish();
}

/** Today's groups, strongest first; empty until they're built. */
export function currentGroups(): readonly Group[] {
  return ranked;
}

/** The name of the stock's group; null when it's in none. */
export const groupOf = (symbol: string): string | null => industries.get(symbol) || null;

/** The day the groups were ranked on. */
export const groupsDay = () => day;

/** As an error where there are none yet, so that the page asks again and doesn't keep an empty answer. */
export function groupRows(): readonly GroupRow[] {
  if (!day) throw new HttpError(503, "The industry groups are worked out once all stocks’ prices and share counts are there");
  return rows;
}

/** The symbols of a group's stocks. */
export const stocksIn = (name: string) => [...industries].filter(([, group]) => group === name).map(([symbol]) => symbol);

/** The part of its company that a listing stands for, by which it weighs in its group's index; null where its size isn't known. */
export const partOf = (symbol: string) => parts.get(symbol) ?? null;

/** Each grouped stock's group, with its rank now and three months ago. */
export function standings(): Map<string, Standing> {
  const groups = new Map(ranked.map(({ name, rank, of, score, members }) => [name, { rank, of, score, stocks: members.length }]));
  return new Map([...industries].map(([symbol, name]) => {
    const group = groups.get(name);
    return [symbol, { name, ...(group && { group }), rankBefore: before.at(-1)!.get(name) ?? null }];
  }));
}
