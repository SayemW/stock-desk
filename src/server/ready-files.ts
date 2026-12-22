// Makes the ready-made files from what is stored: at home when one is asked for, for the host all of them each night.
import { allBars, bulkSplits, storedExtras } from "./bulk.ts";
import { knownFrom } from "./alert-check.ts";
import { announcedDays, storedCompany } from "./companies.ts";
import type { Ranks } from "./measures.ts";
import { daysAfter } from "../shared/periods.ts";
import { LENGTH_FILES, stockFile, type KnownFile, type MarketFile, type StockFile } from "../shared/ready.ts";
import { shortBars, shortTable, type ShortTable } from "../shared/files.ts";
import { lossKey, type Value } from "../shared/measure-types.ts";
import { MEASURES, ruleKey } from "../shared/measures.ts";
import { TREND_REPORTS } from "../shared/trend-reports.ts";
import { BEFORE, type Stocks } from "../shared/stocks.ts";
import { ratedBefore } from "../shared/strength.ts";
import type { ListedReports, PastFile, SplitsFile } from "../shared/ready-past.ts";
import type { Bar, History, Market, Split, SymbolInfo } from "../shared/types.ts";

/** The file of each of the stocks that has prices, one at a time. */
export function* stockFiles(stocks: readonly SymbolInfo[], { prices, grades }: Ranks): Generator<StockFile> {
  const infos = new Map(stocks.map((s) => [s.symbol, s])), extras = storedExtras();
  const announced = announcedDays(stocks.length === 1 ? stocks[0]!.symbol : undefined);
  for (const [symbol, bars] of allBars(infos.keys())) {
    if (!bars.length) continue;
    const own = extras.get(symbol);
    yield stockFile({
      ...infos.get(symbol)!, bars, splits: bulkSplits(symbol), dividends: own?.dividends ?? null, firstTrade: own?.firstTradeDate ?? null,
      company: storedCompany(symbol) ?? null, announced: announced.get(symbol) ?? null,
      strengthBefore: ratedBefore(prices?.prior ?? [], symbol), unrated: grades?.unrated[symbol],
    });
  }
}

/** `indexes` are whole histories; the file has the days that the stocks' files have. */
export function marketFile(day: string, market: Market, indexes: readonly History[], days: number): MarketFile {
  return { day, market, indexes: Object.fromEntries(indexes.map(({ symbol, bars }) => [symbol, shortBars(bars.slice(-days))])) };
}

/** What the page shows before anybody picks a column or a screen; the rest is in `table`. */
const FIRST = [
  "priceDay", "partial", "epsEstimated", "companyRead", "exchange", "description",
  "combined", "strength12", "earnings", "industryRating", "pressure", "business",
  "price", "change", "volume", "volumeVsAverage", "avgVolume", "marketValue", "offHigh", "changeOver:12:m", "epsChange0", lossKey("epsChange0"), "salesChange0",
];

/** The changes in earnings that can be from a loss. */
const EPS_CHANGES = ["epsChange1", "epsChange2", "epsChange3", "yearEpsChange"];

/** Every measure, whether a change is from a loss, and the lengths that reports go by. */
const EVERY = [...new Set([...MEASURES.map((m) => m.id), ...EPS_CHANGES.map(lossKey), ...Object.values(TREND_REPORTS).flatMap(({ rules }) => rules.map(ruleKey))])];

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

/** One measure over one length, for each of `LENGTH_FILES`. */
export function* lengthTables(stocks: Stocks): Generator<{ name: string; table: ShortTable }> {
  for (const { name, key } of LENGTH_FILES) yield { name, table: columnsOf(stocks, [key]) };
}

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
