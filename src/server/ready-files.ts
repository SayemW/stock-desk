// Makes the ready-made files from what is stored: at home when one is asked for, for the host all of them each night.
import { allBars, bulkSplits, storedExtras } from "./bulk.ts";
import { announcedDays, storedCompany } from "./companies.ts";
import type { Ranks } from "./measures.ts";
import { stockFile, type MarketFile, type StockFile } from "../shared/ready.ts";
import { shortBars } from "../shared/files.ts";
import type { History, Market, SymbolInfo } from "../shared/types.ts";

/** The file of each of the stocks that has prices, one at a time. */
export function* stockFiles(stocks: readonly SymbolInfo[], { prices }: Ranks): Generator<StockFile> {
  const infos = new Map(stocks.map((s) => [s.symbol, s])), extras = storedExtras();
  const announced = announcedDays(stocks.length === 1 ? stocks[0]!.symbol : undefined);
  for (const [symbol, bars] of allBars(infos.keys())) {
    if (!bars.length) continue;
    const own = extras.get(symbol);
    yield stockFile({
      ...infos.get(symbol)!, bars, splits: bulkSplits(symbol), dividends: own?.dividends ?? [], firstTrade: own?.firstTradeDate ?? null,
      company: storedCompany(symbol) ?? null, announced: announced.get(symbol) ?? null,
      strengthBefore: (prices?.prior ?? []).flatMap(({ date, ranks }) => (date ? [{ date, rank: ranks[symbol] ?? null }] : [])),
    });
  }
}

/** `indexes` are whole histories; the file has the days that the stocks' files have. */
export function marketFile(day: string, market: Market, indexes: readonly History[], days: number): MarketFile {
  return { day, market, indexes: Object.fromEntries(indexes.map(({ symbol, bars }) => [symbol, shortBars(bars.slice(-days))])) };
}
