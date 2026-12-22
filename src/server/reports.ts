import { quarterlyGrowth } from "./companies.ts";
// Works the reports and market breadth out once after each download and keeps them.
import type { BulkStatus } from "./bulk.ts";
import { HttpError } from "./fetch.ts";
import { justReported, type Measured } from "./measures.ts";
import { readPrices } from "./pass.ts";
import { breadthBuilder } from "../shared/market.ts";
import { REPORTS, reportBuilder } from "../shared/reports.ts";
import type { Bar, Market, Report, ReportName, SymbolInfo } from "../shared/types.ts";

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

type Found = ReturnType<ReturnType<typeof reportBuilder>["finish"]>;

/** A report of a past day, from what was found and measured for it. */
export function pastReport(name: string, found: Found, measured: Measured): Report {
  if (!Object.hasOwn(REPORTS, name)) throw new HttpError(404, "No such report");
  const all = { expected: measured.stocks.size, complete: true };
  if (name === "just-reported") return { ...justReported(measured), title: REPORTS[name], ...all };
  const snapshot = found(name as ReportName);
  const change = (symbol: string, key: string) => (measured.stocks.get(symbol)?.values[key] ?? null) as number | null;
  const rows = snapshot.rows.map((row) => ({ ...row, epsChange: change(row.symbol, "epsChange0"), salesChange: change(row.symbol, "salesChange0") }));
  return { ...snapshot, rows, ...all };
}

export function market(status: BulkStatus): Market {
  return { days: breadth, expected: status.expected, complete: status.complete };
}
