// A night's whole set of ready-made files, each zipped as the host hands it on. See docs/ready-made.md.
import { gzipSync } from "node:zlib";
import { groupHistory } from "./group-routes.ts";
import { groupRows, groupsDay } from "./groups.ts";
import { stocksOf, type Ranks } from "./measures.ts";
import { firstTable, knownFile, lengthTable, marketFile, restTable, stockFiles } from "./ready-files.ts";
import { readBars, shortBars } from "../shared/files.ts";
import { INDEX } from "./refresh.ts";
import { etfsFile, LENGTH_FILES, type StockFile } from "../shared/ready.ts";
import type { Groups } from "../shared/industry.ts";
import { INDEXES } from "../shared/market.ts";
import { splitsFile, type ListedReports } from "../shared/ready-past.ts";
import { aggregate } from "../shared/series.ts";
import type { Bar, Etf, History, Market, Split, SymbolInfo } from "../shared/types.ts";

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
  /** For the search alone. */
  etfs: readonly Etf[];
}

/** What makes each file of a night by its path, without those that go through every stock's prices. It throws where the night isn't whole. */
export function makersOf({ ranks, market, reports, indexes }: Omit<Night, "symbols" | "firstDay" | "etfs">) {
  const stocks = stocksOf(ranks), day = stocks.asOf;
  if (!day || !stocks.updated || !market.complete) throw new Error("The prices aren't all there");
  // Fetched after the stocks, they may have a later day already.
  const until = new Map(indexes.map((h) => [h.symbol, { ...h, bars: h.bars.filter((b) => b.time <= day) }]));
  for (const { symbol, name, needed } of INDEXES) {
    const last = until.get(symbol)?.bars.at(-1)?.time;
    if (!last || (needed && last !== day)) throw new Error(`${name} has no price of ${day}`);
  }
  if (groupsDay() !== day) throw new Error(`The industry groups aren't of ${day}`);
  const groups = groupRows(), index = until.get(INDEX)!;
  const made = new Map<string, () => unknown>([
    ["groups", (): Groups => ({ groups: [...groups], asOf: day, complete: true })],
    ["first", () => firstTable(stocks)],
    ["table", () => restTable(stocks)],
    ["reports", () => reports],
    ["market", () => marketFile({ day, updated: stocks.updated }, market, [index], DAYS)],
  ]);
  for (const { symbol, bars } of until.values()) {
    if (symbol !== INDEX) made.set(`index/${symbol}`, () => shortBars(bars.slice(-DAYS)));
    made.set(`weeks/${symbol}`, () => shortBars(aggregate(bars, "W")));
  }
  for (const { symbol } of groups) made.set(`group/${symbol}`, () => shortBars(groupHistory(symbol, index.bars).bars));
  for (const { name, key } of LENGTH_FILES) made.set(`period/${name}`, () => lengthTable(stocks, key));
  return { day, updated: stocks.updated, stocks, made };
}

/** One file at a time, as all of them together are large. It throws where the night isn't whole. `look` sees each stock's. */
export function* readyFiles(night: Night, look?: (file: StockFile) => void): Generator<MadeFile> {
  const { day, stocks, made } = makersOf(night);
  for (const [path, make] of made) yield zip(path, make());
  const known: { symbol: string; bars: Bar[]; splits: Split[] }[] = [];
  for (const file of stockFiles(night.symbols, stocks, night.ranks)) {
    known.push({ symbol: file.symbol, bars: readBars(file.bars).slice(-199), splits: file.splits });
    look?.(file);
    yield zip(`stock/${file.symbol}`, file);
  }
  if (known.length !== stocks.symbols.length) throw new Error(`${known.length} stocks have a file, and ${stocks.symbols.length} are in the table`);
  yield zip("splits", splitsFile(known, night.firstDay));
  yield zip("known", knownFile(day, known));
  yield zip("etfs", etfsFile(night.etfs));
}
