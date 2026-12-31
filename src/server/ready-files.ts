// Makes the ready-made files from what is stored: at home when one is asked for, for the host all of them each night.
import { allBars, bulkSplits, storedExtras, storedHistory, sureBars } from "./bulk.ts";
import { announcedDays, filedCompany, olderFigures, storedCompany } from "./companies.ts";
import type { Ranks } from "./measures.ts";
import { namesakes, ownersOf } from "./owners.ts";
import { yahooCount } from "./share-counts.ts";
import { knownFrom } from "../shared/alert-check.ts";
import { adjustedShown } from "./shown.ts";
import { changed } from "../shared/older-figures.ts";
import { filedBeside, type CompanyFile } from "../shared/past-company.ts";
import { withAdjusted } from "../shared/shown-eps.ts";
import { daysAfter } from "../shared/periods.ts";
import { stockFile, type KnownFile, type MarketFile, type StockFile } from "../shared/ready.ts";
import { officialColumn, shortBars, shortTable, written, type ShortTable } from "../shared/files.ts";
import { lossKey, officialKey, yearKey, type Value } from "../shared/measure-types.ts";
import { MEASURES, parseKey, ruleKey } from "../shared/measures.ts";
import { TREND_REPORTS } from "../shared/trend-reports.ts";
import { BEFORE, otherName, values, type Stocks } from "../shared/stocks.ts";
import { ratedBefore } from "../shared/strength.ts";
import type { ListedReports, PastFile, SplitsFile } from "../shared/ready-past.ts";
import type { Bar, History, Market, Split, SymbolInfo } from "../shared/types.ts";

interface About { alike: ReadonlyMap<string, readonly string[]>; announced: ReadonlyMap<string, string>; ranks: Ranks; measured: ReadonlyMap<string, StockFile["measured"]>; updated: string | null }

/** Every measure of these stocks, a row for each. */
function measuredOf(stocks: Stocks, symbols: readonly string[]): About["measured"] {
  return new Map(values(stocks, { symbols, ids: MEASURES.map((m) => m.id) }).rows.map((row) =>
    [row.symbol, { ...row, values: Object.fromEntries(Object.entries(row.values).map(([key, value]) => [key, written(key, value)])) }]));
}

/** A company as its stock's page shows it: by its adjusted earnings where the table and the ratings go by them, too. */
function figuresOf(symbol: string, splits: readonly Split[]): CompanyFile {
  const company = storedCompany(symbol, undefined, splits) ?? null, older = olderFigures(symbol, splits), adjusted = company && adjustedShown(symbol, splits);
  if (!company) return { company, older };
  const count = yahooCount(symbol), filed = filedBeside(filedCompany(symbol, splits)!, company);
  return {
    company: withAdjusted(company, adjusted), older: adjusted ? older && changed(older, (figures) => withAdjusted(figures, adjusted)) : older,
    ...(filed && { filed }), ...(count && { yahooCount: count }),
  };
}

/** Null for a stock that the last pass hasn't measured. */
function fileOf(info: SymbolInfo, { bars, splits, dividends, firstTradeDate, wasCut }: Omit<History, "symbol" | "fetchedAt">, { alike, announced, ranks: { prices, grades }, measured, updated }: About): StockFile | null {
  const { symbol } = info, own = measured.get(symbol);
  return own ? stockFile({
    ...info, updated, bars, splits, dividends: dividends ?? null, firstTrade: firstTradeDate, ...(wasCut && { wasCut }), measured: own,
    ...figuresOf(symbol, splits), owners: ownersOf(symbol, alike.get(symbol)), announced: announced.get(symbol) ?? null,
    strengthBefore: ratedBefore(prices?.prior ?? [], symbol), unrated: grades?.unrated[symbol],
  }) : null;
}

/** The file of each of the `stocks`, one at a time. */
export function* stockFiles(all: readonly SymbolInfo[], stocks: Stocks, ranks: Ranks): Generator<StockFile> {
  const infos = new Map(all.map((s) => [s.symbol, s])), extras = storedExtras();
  const about = { alike: namesakes(all), announced: announcedDays(), ranks, measured: measuredOf(stocks, stocks.symbols), updated: stocks.updated };
  for (const [symbol, bars] of allBars(stocks.symbols)) {
    const own = extras.get(symbol), info = infos.get(symbol);
    const file = info && fileOf(info, { bars, splits: bulkSplits(symbol), dividends: own?.dividends, firstTradeDate: own?.firstTradeDate ?? null, wasCut: own?.wasCut }, about);
    if (file) yield file;
  }
}

/** One stock's file, without going through all that is stored; null where it has none. */
export function oneStockFile(info: SymbolInfo, stocks: Stocks, { alike, ranks }: Pick<About, "alike" | "ranks">): StockFile | null {
  const { symbol } = info, history = storedHistory(symbol);
  return history && fileOf(info, { ...history, bars: sureBars(history.bars) }, { alike, ranks, announced: announcedDays(symbol), measured: measuredOf(stocks, [symbol]), updated: stocks.updated });
}

/** `indexes` are whole histories; the file has the days that the stocks' files have. */
export function marketFile({ day, updated }: Pick<MarketFile, "day" | "updated">, market: Market, indexes: readonly History[], days: number): MarketFile {
  return { day, updated, market, indexes: Object.fromEntries(indexes.map(({ symbol, bars }) => [symbol, shortBars(bars.slice(-days))])) };
}

/** What the page shows before anybody picks a column or a screen; the rest is in `table`. */
const FIRST = [
  "priceDay", "partial", "epsEstimated", "companyRead", "exchange", "description",
  "combined", "strength12", "earnings", "business",
  "price", "change", "volume", "volumeVsAverage", "avgVolume", "marketValue", "offHigh", "changeOver:12:m", "epsChange0", lossKey("epsChange0"), "salesChange0",
];

/** The changes in earnings that can be from a loss. */
const EPS_CHANGES = ["epsChange1", "epsChange2", "epsChange3", "yearEpsChange"];

/** The lengths that reports go by, without those a measure has of itself: that column would be there twice. */
const LENGTHS = Object.values(TREND_REPORTS).flatMap(({ rules }) => rules.map(ruleKey)).filter((key) => otherName(key) !== parseKey(key)?.measure.id);

/** Every measure, whether a change is from a loss and a margin a year's, and those lengths. */
const EVERY = [...new Set([...MEASURES.map((m) => m.id), ...EPS_CHANGES.map(lossKey), yearKey("netMargin"), ...LENGTHS])];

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
  const table = shortTable({ asOf, updated, symbols: named ? [...symbols] : [], names: named ? [...names] : [], columns: Object.fromEntries(keys.map((key) => [key, column(key)])) });
  for (const { id } of MEASURES) if (keys.includes(id)) Object.assign(table.columns, officialColumn(id, column(id), symbols.map((_, i) => stocks.value(i, officialKey(id)))));
  return table;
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
  const { columns: all } = table, needed = new Set([yearKey("netMargin"), ...Object.values(all).flatMap((column) => ("like" in column ? [column.like] : []))]);
  const columns = Object.entries(all).filter(([key, column]) => needed.has(key) || !Array.isArray(column) || column.some((value) => value !== null));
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
