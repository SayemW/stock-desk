// Makes the ready-made files from what is stored: at home when one is asked for, for the host all of them each night.
import { allBars, bulkSplits, storedExtras } from "./bulk.ts";
import { knownFrom } from "./alert-check.ts";
import { announcedDays, storedCompany } from "./companies.ts";
import type { Ranks } from "./measures.ts";
import { namesakes, ownersOf } from "./owners.ts";
import { daysAfter } from "../shared/periods.ts";
import { stockFile, type KnownFile, type MarketFile, type StockFile } from "../shared/ready.ts";
import { KEPT } from "./yahoo.ts";
import { shortBars, shortTable, type ShortTable } from "../shared/files.ts";
import type { Value } from "../shared/measure-types.ts";
import { MEASURES, ruleKey } from "../shared/measures.ts";
import { TREND_REPORTS } from "../shared/trend-reports.ts";
import { BEFORE, type Stocks } from "../shared/stocks.ts";
import type { ListedReports, PastFile, SplitsFile } from "../shared/ready-past.ts";
import type { Bar, History, Market, Split, SymbolInfo } from "../shared/types.ts";

interface About { alike: ReadonlyMap<string, readonly string[]>; announced: ReadonlyMap<string, string>; prices: Ranks["prices"] }

function fileOf(info: SymbolInfo, { bars, splits, dividends, firstTradeDate }: Omit<History, "symbol" | "fetchedAt">, { alike, announced, prices }: About): StockFile {
  const { symbol } = info;
  return stockFile({
    ...info, bars, splits, dividends: dividends ?? null, firstTrade: firstTradeDate,
    company: storedCompany(symbol) ?? null, owners: ownersOf(symbol, alike.get(symbol)), announced: announced.get(symbol) ?? null,
    strengthBefore: (prices?.prior ?? []).flatMap(({ date, ranks }) => (date ? [{ date, rank: ranks[symbol] ?? null }] : [])),
  });
}

/** The file of each of the stocks that has prices, one at a time. */
export function* stockFiles(stocks: readonly SymbolInfo[], { prices }: Ranks): Generator<StockFile> {
  const infos = new Map(stocks.map((s) => [s.symbol, s])), extras = storedExtras();
  const about = { alike: namesakes(stocks), announced: announcedDays(), prices };
  for (const [symbol, bars] of allBars(infos.keys())) {
    if (bars.length) yield fileOf(infos.get(symbol)!, { bars, splits: bulkSplits(symbol), dividends: extras.get(symbol)?.dividends, firstTradeDate: extras.get(symbol)?.firstTradeDate ?? null }, about);
  }
}

/** One stock's, from its prices of this moment, without going through all that is stored. */
export const stockFileNow = ({ symbol, bars, ...rest }: History, all: readonly SymbolInfo[], { prices }: Ranks): StockFile =>
  fileOf(all.find((s) => s.symbol === symbol)!, { ...rest, bars: bars.slice(-KEPT) }, { alike: namesakes(all), announced: announcedDays(symbol), prices });

/** `indexes` are whole histories; the file has the days that the stocks' files have. */
export function marketFile(day: string, market: Market, indexes: readonly History[], days: number): MarketFile {
  return { day, market, indexes: Object.fromEntries(indexes.map(({ symbol, bars }) => [symbol, shortBars(bars.slice(-days))])) };
}

/** What the page shows before anybody picks a column or a screen; the rest is in `table`. */
const FIRST = [
  "priceDay", "partial", "epsEstimated", "companyRead", "exchange", "description",
  "combined", "strength12", "earnings", "industryRating", "pressure", "business",
  "price", "change", "volume", "volumeVsAverage", "avgVolume", "marketValue", "offHigh", "changeOver:12:m", "epsChange0", "salesChange0",
];

/** Every measure, and the lengths that reports go by. */
const EVERY = [...MEASURES.map((m) => m.id), ...new Set(Object.values(TREND_REPORTS).flatMap(({ rules }) => rules.map(ruleKey)))].filter((key, i, all) => all.indexOf(key) === i);

/** What `Stocks.value` doesn't answer, and `fromTable` reads. */
const BESIDE: Record<string, (stocks: Stocks, i: number) => Value> = {
  companyRead: (stocks, i) => stocks.value(i, "epsChange0") !== undefined,
  ...Object.fromEntries(Object.entries(BEFORE).map(([key, of]) => [key, (stocks: Stocks, i: number) => { const before = stocks.before(i); return before && of(before); }])),
};

/** Only `first` names the stocks. The others are in its order, and of the same `updated`. */
function columnsOf(stocks: Stocks, keys: readonly string[], named = false): ShortTable {
  const { asOf, updated, symbols, names } = stocks;
  if (!asOf || !updated || symbols.some((_, i) => !stocks.value(i, "priceDay"))) throw new Error("Not every stock has the day of its price");
  const column = (key: string) => symbols.map((_, i) => (BESIDE[key] ? BESIDE[key](stocks, i) : stocks.value(i, key) ?? null));
  return shortTable({ asOf, updated, symbols: named ? [...symbols] : [], names: named ? [...names] : [], columns: Object.fromEntries(keys.map((key) => [key, column(key)])) });
}

export const firstTable = (stocks: Stocks): ShortTable => columnsOf(stocks, FIRST, true);
/** Every measure that isn't in `first`. */
export const restTable = (stocks: Stocks): ShortTable =>
  columnsOf(stocks, [...EVERY, ...Object.keys(BEFORE)].filter((key) => !FIRST.includes(key)));

/** On a past day there are these lengths besides the usual ones, and no files for others. */
const PAST_LENGTHS = ["changeOver:1:m", "changeOver:3:m", "changeOver:6:m", "vsAverage:10:d", "vsAverage:21:d", "vsAverage:200:d"];

/** All that is known of a past day, in one: whoever looks at one asks for this alone. */
export function pastFile(stocks: Stocks, reports: ListedReports, splits: SplitsFile): PastFile {
  const table = columnsOf(stocks, [...new Set([...FIRST, ...EVERY, ...PAST_LENGTHS])], true);
  const columns = Object.entries(table.columns).filter(([, column]) => !Array.isArray(column) || column.some((value) => value !== null));
  return { table: { ...table, columns: Object.fromEntries(columns) }, reports, splits };
}

/** One measure over one length, by its key. */
export const lengthTable = (stocks: Stocks, key: string): ShortTable => columnsOf(stocks, [key]);

/** Of every stock that traded on `day`, what the check of the alerts needs of the days before. */
export function knownFile(day: string, stocks: Iterable<{ symbol: string; bars: readonly Bar[]; splits: readonly Split[] }>): KnownFile {
  const yearAgo = daysAfter(day, -366), round = (mean: number | null) => mean && Number(mean.toFixed(4));
  return { day, stocks: Object.fromEntries([...stocks].flatMap(({ symbol, bars, splits }): [string, KnownFile["stocks"][string]][] => {
    const known = knownFrom(bars, splits, daysAfter(day, 1));
    if (known?.day !== day) return [];
    const late = splits.filter((s) => s.date > yearAgo).map((s): [string, number] => [s.date, s.ratio]);
    const own: KnownFile["stocks"][string] = [known.close, round(known.mean49), round(known.mean199)];
    if (late.length) own.push(late);
    return [[symbol, own]];
  })) };
}
