// What the page asks about the industry groups.
import { barsOf, sureBars } from "./bulk.ts";
import { allCompanies } from "./companies.ts";
import { HttpError } from "./fetch.ts";
import { groupOf, groupRows, partOf, stocksIn } from "./groups.ts";
import { values, type Ranks } from "./measures.ts";
import { countsOf } from "../shared/eps-estimate.ts";
import { groupIndexes, FEWEST, type Holding } from "../shared/group-index.ts";
import { bestFirst, PLACES, placesOf, readStocksOf, type GroupRow, type InGroup } from "../shared/industry.ts";
import { reportRow, ROW_MEASURES } from "../shared/report-rows.ts";
import { onDays } from "../shared/strength.ts";
import type { Bar, History, Report } from "../shared/types.ts";

/** Two years, as much as a stock's own file is to have. */
const SESSIONS = 504;
/** What the index stands at on its first day. */
const START = 100;

/** Where the stock stands in its group; null for one in none, and an error while there are no groups yet. */
export function inGroup(symbol: string, ranks: Ranks): InGroup | null {
  groupRows();
  const group = groupOf(symbol);
  return group === null ? null : { group, places: placesOf(symbol, values({ symbols: stocksIn(group), ids: PLACES }, ranks).rows) };
}

/** The stocks of a group or a sector, the best first. */
export function stocksReport(name: string, complete: boolean, ranks: Ranks): Report | null {
  const about = readStocksOf(name);
  if (!about) return null;
  const groups = groupRows().filter((g) => (about.kind === "group" ? g.name : g.sector) === about.name);
  if (!groups.length) throw new HttpError(404, `There is no ${about.kind} called ${about.name}`);
  const symbols = groups.flatMap((g) => stocksIn(g.name));
  const { rows, asOf } = values({ symbols, ids: [...new Set([...PLACES, ...ROW_MEASURES])] }, ranks);
  return { title: about.name, rows: bestFirst(rows).map(reportRow), asOf, covered: rows.length, expected: symbols.length, complete };
}

/** By the pass that ranked the groups and the index's day: another pass may have other stocks in a group, on the same day too. */
const made = new WeakMap<readonly GroupRow[], Map<string, History>>();

/**
 * A group's index as a chart shows a stock. There are only closes: the highs of stocks that
 * come at different times of the day don't add up to the group's. Volume is its stocks' shares together, and 0 on a day on which one's isn't known.
 */
export function groupHistory(symbol: string, index: readonly { time: string }[]): History {
  const groups = groupRows(), group = groups.find((g) => g.symbol === symbol);
  if (!group) throw new HttpError(404, "There is no such group");
  const calendar = index.slice(-SESSIONS).map((b) => b.time), key = `${symbol} ${calendar.at(-1)}`;
  const ofPass = made.get(groups) ?? new Map<string, History>(), found = ofPass.get(key) ?? { symbol, bars: groupBars(stocksIn(group.name), calendar), splits: [], firstTradeDate: null, fetchedAt: new Date().toISOString() };
  made.set(groups, ofPass.set(key, found));
  return found;
}

function groupBars(symbols: readonly string[], calendar: readonly string[]): Bar[] {
  const days = new Map(calendar.map((day, i) => [day, i])), volume = new Float64Array(calendar.length);
  const holdings = [...allCompanies(symbols)].flatMap((company): Holding[] => {
    const own = onDays(sureBars(barsOf(company.symbol)), days), part = partOf(company.symbol);
    if (!own) return [];
    own.volume.forEach((shares, day) => { volume[day]! += shares; });
    return [{ industry: "group", close: own.close, first: own.first, counts: part === null ? [] : countsOf(company), part: part ?? 0 }];
  });
  const { value, stocks } = groupIndexes(holdings, calendar).get("group") ?? { value: [], stocks: [] };
  const first = [...stocks].findIndex((count) => count >= FEWEST);
  if (first < 0) return [];
  const closes = [...value].slice(first).map((x) => Math.round(START * 100 * x / value[first]!) / 100);
  return calendar.slice(first).map((time, i) => {
    const close = closes[i]!, shares = volume[first + i]!, before = Number.isNaN(shares) ? closes[i - 1] ?? close : close;
    // With a range, by which `hasVolume` tells that the shares of that day aren't known.
    return { time, open: close, high: Math.max(close, before), low: Math.min(close, before), close, volume: shares || 0 };
  });
}
