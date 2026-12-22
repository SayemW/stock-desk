// A night's whole set of ready-made files, each zipped as the host hands it on. See docs/ready-made.md.
import { gzipSync } from "node:zlib";
import { stocksOf, type Ranks } from "./measures.ts";
import { firstTable, knownFile, lengthTables, marketFile, restTable, stockFiles } from "./ready-files.ts";
import { readBars, shortBars } from "../shared/files.ts";
import { INDEX } from "./refresh.ts";
import { INDEXES } from "../shared/market.ts";
import { splitsFile, type ListedReports } from "../shared/ready-past.ts";
import { aggregate } from "../shared/series.ts";
import type { Bar, History, Market, Split, SymbolInfo } from "../shared/types.ts";

/** How many days of an index go with the stocks' two years. */
const DAYS = 504;

export interface MadeFile {
  /** Below the night's own address, as "stock/AAPL". */
  path: string;
  /** Before zipping. */
  bytes: number;
  body: Buffer;
}

export function zip(path: string, content: unknown): MadeFile {
  const text = Buffer.from(JSON.stringify(content));
  return { path, bytes: text.length, body: gzipSync(text, { level: 9 }) };
}

export interface Night {
  symbols: readonly SymbolInfo[];
  ranks: Ranks;
  market: Market;
  reports: ListedReports;
  /** The first past day that can be shown. */
  firstDay: string;
  /** The whole histories of `INDEXES`. */
  indexes: readonly History[];
}

/** One file at a time, as all of them together are large. It throws where the night isn't whole. */
export function* readyFiles({ symbols, ranks, market, reports, firstDay, indexes }: Night): Generator<MadeFile> {
  const stocks = stocksOf(ranks), day = stocks.asOf;
  if (!day || !market.complete) throw new Error("The prices aren't all there");
  // Fetched after the stocks, they may have a later day already.
  const until = indexes.map((h) => ({ ...h, bars: h.bars.filter((b) => b.time <= day) }));
  const late = INDEXES.find(({ symbol }) => until.find((h) => h.symbol === symbol)?.bars.at(-1)?.time !== day);
  if (late) throw new Error(`${late.name} has no price of ${day}`);
  yield zip("first", firstTable(stocks));
  yield zip("table", restTable(stocks));
  yield zip("reports", reports);
  yield zip("market", marketFile(day, market, until.filter((h) => h.symbol === INDEX), DAYS));
  for (const { symbol, bars } of until) if (symbol !== INDEX) yield zip(`index/${symbol}`, shortBars(bars.slice(-DAYS)));
  for (const { symbol, bars } of until) yield zip(`weeks/${symbol}`, shortBars(aggregate(bars, "W")));
  for (const { name, table } of lengthTables(stocks)) yield zip(`period/${name}`, table);
  const known: { symbol: string; bars: Bar[]; splits: Split[] }[] = [];
  for (const file of stockFiles(symbols, ranks)) {
    known.push({ symbol: file.symbol, bars: readBars(file.bars).slice(-199), splits: file.splits });
    yield zip(`stock/${file.symbol}`, file);
  }
  if (known.length !== stocks.symbols.length) throw new Error(`${known.length} stocks have a file, and ${stocks.symbols.length} are in the table`);
  yield zip("splits", splitsFile(known, firstDay));
  yield zip("known", knownFile(day, known));
}
