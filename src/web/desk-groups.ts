// What the page asks about the industry groups, read out of the ready-made files.
import { readBars, type ShortBars } from "../shared/files.ts";
import { bestFirst, PLACES, placesOf, readStocksOf, type Groups, type InGroup } from "../shared/industry.ts";
import type { MarketFile } from "../shared/ready.ts";
import { reportRow, ROW_MEASURES } from "../shared/report-rows.ts";
import { values, type Stocks } from "../shared/stocks.ts";
import type { History, Report } from "../shared/types.ts";
import type { Nightly } from "./night.ts";
import { Refused } from "./own.ts";

/** A stock's group is the measure of this name. */
const GROUP = "groupName";
const REPORT = [...new Set([...PLACES, ...ROW_MEASURES])];
/** What of the table is needed. */
export const IN_GROUPS = [GROUP, ...REPORT];

const groupsOf = (night: Nightly) => night.file<Groups>("groups");
const stocksIn = (stocks: Stocks, names: ReadonlySet<unknown>) => stocks.symbols.filter((_, i) => names.has(stocks.value(i, GROUP)));

/** A group's index, two years of it. */
export async function groupHistory(night: Nightly, symbol: string): Promise<History> {
  if (!(await groupsOf(night)).groups.some((group) => group.symbol === symbol)) throw new Refused(404, "There is no such group");
  const [short, { updated }] = await Promise.all([night.file<ShortBars>(`group/${symbol}`), night.file<MarketFile>("market")]);
  return { symbol, bars: readBars(short), splits: [], firstTradeDate: null, fetchedAt: updated ?? "" };
}

/** Where a stock stands in its group; null for one in none. */
export function inGroup(stocks: Stocks, symbol: string): InGroup | null {
  const at = stocks.symbols.indexOf(symbol), group = at < 0 ? null : stocks.value(at, GROUP);
  if (typeof group !== "string" || !group) return null;
  return { group, places: placesOf(symbol, values(stocks, { symbols: stocksIn(stocks, new Set([group])), ids: PLACES }).rows) };
}

/** The stocks of a group or a sector, the best first. `name` is a report's (`readStocksOf`). */
export function stocksReport(stocks: Stocks, { groups }: Groups, name: string): Report {
  const about = readStocksOf(name)!, wanted = groups.filter((g) => (about.kind === "group" ? g.name : g.sector) === about.name);
  if (!wanted.length) throw new Refused(404, `There is no ${about.kind} called ${about.name}`);
  const symbols = stocksIn(stocks, new Set(wanted.map((g) => g.name))), { rows, asOf } = values(stocks, { symbols, ids: REPORT });
  return { title: about.name, rows: bestFirst(rows).map(reportRow), asOf, covered: rows.length, expected: symbols.length, complete: true };
}
