// Ranks the industry groups from the stored prices and companies, now and in the past.
import { allCompanies } from "./companies.ts";
import { readPrices } from "./pass.ts";
import { allSymbols } from "./symbols.ts";
import { GROUP_SESSIONS, groupLetter, STRENGTH } from "../shared/formulas.ts";
import { groupIndexes, strongestGroups, type Holding } from "../shared/group-index.ts";
import { assignGroups } from "../shared/groupings.ts";
import { leaders, listingShares, rankGroups, type Group } from "../shared/groups.ts";
import { percentChange, yearExtremes } from "../shared/series.ts";
import { onDays } from "../shared/strength.ts";
import type { Bar, Company, IndustryView, SymbolInfo } from "../shared/types.ts";

/** Sessions back: a week and three months. */
const BACK = [5, 63];
/** How many days the indexes need for the strength three months ago. */
const DAYS = 1 + STRENGTH.months6.at(-1)![0] + BACK.at(-1)!;

export const receiptsOf = (stocks: readonly SymbolInfo[]) => new Set(stocks.filter((s) => s.receipt).map((s) => s.symbol));

interface Day {
  change: number | null;
  high: boolean;
  low: boolean;
}

let ranked: Group[] = [];
/** The groups' ranks at each of `BACK`. */
let before: Map<string, number>[] = BACK.map(() => new Map());
let industries = new Map<string, string>();
let latest = new Map<string, Day>();

/** A stock can be one of its group's strongest from this price and this much traded a day, in US dollars. */
const PRICE = 5;
const TRADED = 2e6;

/** What the latest day did to the stock's price and its year's high and low. */
function latestDay(bars: readonly Bar[]): Day {
  const last = bars.at(-1)!, previous = bars.at(-2);
  return { change: previous ? percentChange(last.close, previous.close) : null, ...yearExtremes(bars) };
}

/** The stock's size, and whether it can be one of its group's strongest. */
function standing(bars: readonly Bar[], shares: number | null) {
  const last = bars.at(-1), recent = bars.slice(-50);
  const traded = recent.reduce((sum, b) => sum + b.close * b.volume, 0) / (recent.length || 1);
  return { marketValue: shares && last ? shares * last.close : null, traded, counts: !!last && last.close >= PRICE && traded >= TRADED };
}

/** The company's share counts; the latest for all days where only that is stored. */
const countsOf = ({ counts, shares }: Company) => (counts?.length ? counts : shares ? [{ from: "", shares }] : []);

/**
 * Collects the groups one stock at a time; `finish` puts the new ranking in place of the old.
 * `receipts` are the listings that stand for some other number of shares: their size isn't known.
 */
export function groupsBuilder(companies: ReadonlyMap<string, Company>, index: readonly Bar[], receipts: ReadonlySet<string>) {
  const calendar = index.slice(-DAYS).map((b) => b.time);
  const days = new Map(calendar.map((day, i) => [day, i]));
  const last = calendar.length - 1, then = Math.max(0, last - GROUP_SESSIONS);
  const stocks: (ReturnType<typeof standing> & Pick<Holding, "close" | "first"> & { symbol: string; sic: string; score: number | null })[] = [];
  const nextDays = new Map<string, Day>();
  return {
    /** Stocks without a company are in no group. */
    add(symbol: string, bars: readonly Bar[]) {
      const company = companies.get(symbol), own = company && onDays(bars, days);
      if (!own) return;
      const { close, first } = own;
      stocks.push({ symbol, sic: company.sic, close, first, ...standing(bars, receipts.has(symbol) ? null : company.shares), score: first > then ? null : close[last]! / close[then]! - 1 });
      // A stock that hasn't traded on the latest day says nothing about it.
      if (bars.at(-1)!.time === calendar[last]) nextDays.set(symbol, latestDay(bars));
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
      ranked = rankGroups(stocks.map(({ symbol, counts, score }) => ({ symbol, industry: industry(symbol), score, counts })), order);
      before = BACK.map((back) => new Map(strongestGroups(indexes, last - back).map((name, i) => [name, i + 1])));
      industries = nextIndustries;
      latest = nextDays;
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

/** Null when the stock's industry isn't known. */
export function industryOf(symbol: string): IndustryView | null {
  const name = industries.get(symbol);
  if (!name) return null;
  const now = ranked.find((g) => g.name === name);
  const [weekAgo, quarterAgo] = before.map((ranks) => ranks.get(name) ?? null);
  const all = [...industries].filter(([, industry]) => industry === name).map(([s]) => s);
  const today = all.flatMap((s) => latest.get(s) ?? []);
  const changes = today.flatMap((d) => (d.change === null ? [] : [d.change])).sort((a, b) => a - b);
  const rated = now ? leaders(now).map((m) => m.symbol) : [];
  const place = rated.indexOf(symbol);
  return {
    name,
    rank: now?.rank ?? null,
    letter: now ? groupLetter(now.rank, now.of) : null,
    weekAgo: weekAgo!,
    quarterAgo: quarterAgo!,
    of: ranked.length,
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
  return ranked.map((g) => ({ rank: g.rank, name: g.name, stocks: g.members.length, strongest: (leaders(g)[0] ?? g.members[0]!).symbol }));
}

/** Each grouped stock's group, with its rank now and three months ago. */
export function standings() {
  const groups = new Map(ranked.map((g) => [g.name, g]));
  return new Map([...industries].map(([symbol, name]) => {
    const group = groups.get(name);
    return [symbol, { name, group, rankBefore: before.at(-1)!.get(name) ?? null }];
  }));
}
