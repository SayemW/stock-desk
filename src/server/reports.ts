import { quarterlyGrowth } from "./companies.ts";
// Works the reports and market breadth out once after each download and keeps them.
import type { BulkStatus } from "./bulk.ts";
import { HttpError } from "./fetch.ts";
import { stocksOf, type Measured, type Ranks } from "./measures.ts";
import { readPrices } from "./pass.ts";
import { allAdjustedShown } from "./shown.ts";
import { breadthBuilder } from "../shared/market.ts";
import { dataTimes } from "./ready-times.ts";
import { publishedState } from "./published.ts";
import { AVERAGE_RISING } from "../shared/measures.ts";
import { reportBuilder } from "../shared/report-builder.ts";
import { isReport, REPORTS } from "../shared/reports.ts";
import { growthIn, justReported, resultsExpected, topRated, trendReport } from "../shared/stocks.ts";
import { isTrend } from "../shared/trend-reports.ts";
import { LISTED, type ListedReports } from "../shared/ready-past.ts";
import type { Bar, Market, Report, SymbolInfo } from "../shared/types.ts";

let results = reportBuilder().finish();
let breadth = breadthBuilder().finish();
let queue = Promise.resolve();

/** The reports and the breadth, from every stock's bars; `finish` puts them in place of the last ones. */
export function reportsBuilder(stocks: readonly SymbolInfo[]) {
  const names = new Map(stocks.map((s) => [s.symbol, s.name]));
  const rows = reportBuilder();
  const counts = breadthBuilder();
  return {
    add(symbol: string, bars: Bar[]) {
      rows.add(symbol, names.get(symbol)!, bars);
      counts.add(bars);
    },
    finish() {
      results = rows.finish();
      breadth = counts.finish();
    },
  };
}

/** Only the reports. One build at a time; the last one asked for wins. */
export function buildReports(stocks: SymbolInfo[]): Promise<void> {
  queue = queue.then(async () => {
    const builder = reportsBuilder(stocks);
    await readPrices(stocks.map((s) => s.symbol), [builder]);
    builder.finish();
  }).catch((error) => console.error("Couldn't work out the reports:", error));
  return queue;
}

/** The reports that go by measures and ratings, of the latest day or of a past one; null for the others. */
function picked(name: string, ranks: Ranks, measured?: Measured) {
  if (name === "just-reported") return justReported(stocksOf(ranks, measured));
  if (isTrend(name)) return { ...trendReport(stocksOf(ranks, measured), name), column: AVERAGE_RISING };
  if (name === "expected") return { ...resultsExpected(stocksOf(ranks, measured)), column: "expected" };
  return name === "top-rated" ? topRated(stocksOf(ranks, measured)) : null;
}

export function report(name: string, status: BulkStatus, figuresComplete: boolean, ranks: Ranks): Report {
  if (!isReport(name)) throw new HttpError(404, "No such report");
  const found = picked(name, ranks);
  if (found) {
    const complete = status.complete && figuresComplete && (name !== "top-rated" || !!ranks.grades?.strength) && (!isTrend(name) || !!ranks.prices);
    return { ...found, title: REPORTS[name], expected: status.expected, complete };
  }
  const snapshot = results(name);
  // Figures can arrive after prices. Join at read time without changing cached report rows.
  const growth = snapshot.rows.length ? quarterlyGrowth(allAdjustedShown()) : null;
  const rows = snapshot.rows.map(row => {
    const quarter = growth?.get(row.symbol);
    if (!quarter) return row;
    const { epsChange, epsFromLoss, salesChange, epsOfficial } = quarter;
    return { ...row, epsChange, salesChange, ...(epsFromLoss && { epsFromLoss }), ...(epsOfficial !== undefined && { epsOfficial }) };
  });
  return { ...snapshot, rows, expected: status.expected, complete: status.complete };
}

type Found = ReturnType<ReturnType<typeof reportBuilder>["finish"]>;

/** A report of a past day, from what was found and measured for it. */
export function pastReport(name: string, found: Found, { measured, ranks }: { measured: Measured; ranks: Ranks }): Report {
  if (!isReport(name)) throw new HttpError(404, "No such report");
  const all = { expected: measured.stocks.size, complete: true };
  if (name === "top-rated") throw new HttpError(400, "The Composite and EPS Ratings aren't known for past days, so there are no top ratings");
  const chosen = picked(name, ranks, measured);
  if (chosen) return { ...chosen, title: REPORTS[name], ...all };
  const snapshot = found(name);
  const rows = snapshot.rows.map((row) => ({ ...row, ...growthIn((key) => measured.stocks.get(row.symbol)?.values[key]) }));
  return { ...snapshot, rows, ...all };
}

/** The stocks of the reports that no table answers, of the latest day or of what was `found` on a past one. */
export const listedReports = (found: Found = results): ListedReports =>
  Object.fromEntries(LISTED.map((name) => [name, found(name).rows.map((r) => r.symbol)])) as ListedReports;

export function market(status: BulkStatus): Market {
  const figures = publishedState();
  return { days: breadth, expected: status.expected, complete: status.complete, times: dataTimes(), ...(figures && { figuresDay: figures.day }) };
}
