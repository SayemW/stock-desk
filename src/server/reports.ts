import { quarterlyGrowth } from "./companies.ts";
// Works the reports and market breadth out once after each download and keeps them.
import { allBars, type BulkStatus } from "./bulk.ts";
import { HttpError } from "./fetch.ts";
import { justReported } from "./measures.ts";
import { breadthBuilder } from "../shared/market.ts";
import { REPORTS, reportBuilder } from "../shared/reports.ts";
import type { Market, Report, ReportName, SymbolInfo } from "../shared/types.ts";

let results = reportBuilder().finish();
let breadth = breadthBuilder().finish();
let queue = Promise.resolve();

async function build(stocks: SymbolInfo[]) {
  const names = new Map(stocks.map((s) => [s.symbol, s.name]));
  const builder = reportBuilder();
  const counts = breadthBuilder();
  let done = 0;
  for (const [symbol, bars] of allBars(names.keys())) {
    builder.add(symbol, names.get(symbol)!, bars);
    counts.add(bars);
    // Let requests through between batches.
    if (++done % 50 === 0) await new Promise((r) => setImmediate(r));
  }
  results = builder.finish();
  breadth = counts.finish();
}

/** One build at a time; the last one asked for wins. */
export function buildReports(stocks: SymbolInfo[]): Promise<void> {
  queue = queue.then(() => build(stocks)).catch((error) => console.error("Couldn't work out the reports:", error));
  return queue;
}

export function report(name: string, status: BulkStatus, figuresComplete: boolean): Report {
  if (!Object.hasOwn(REPORTS, name)) throw new HttpError(404, "No such report");
  if (name === "just-reported") {
    return { ...justReported(), title: REPORTS[name], expected: status.expected, complete: status.complete && figuresComplete };
  }
  const snapshot = results(name as ReportName);
  // Figures can arrive after prices. Join at read time without changing cached report rows.
  const growth = snapshot.rows.length ? quarterlyGrowth() : null;
  const rows = snapshot.rows.map(row => {
    const quarter = growth?.get(row.symbol);
    return quarter ? { ...row, epsChange: quarter.epsChange, salesChange: quarter.salesChange } : row;
  });
  return { ...snapshot, rows, expected: status.expected, complete: status.complete };
}

export function market(status: BulkStatus): Market {
  return { days: breadth, expected: status.expected, complete: status.complete };
}
