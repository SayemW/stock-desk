// What the page asks about one stock or an index, read out of its ready-made file.
import { readBars, type ShortBars } from "../shared/files.ts";
import { INDEXES, indexFigures } from "../shared/market.ts";
import type { StockValues, Value } from "../shared/measure-types.ts";
import { quote, type Quote } from "../shared/alerts.ts";
import { MEASURES } from "../shared/measures.ts";
import { daysBetween } from "../shared/periods.ts";
import { historyOf, recentFinancials, type MarketFile } from "../shared/ready.ts";
import type { Rated } from "../shared/strength.ts";
import type { Bar, History, Row } from "../shared/types.ts";
import type { Nightly } from "./night.ts";
import { loadLater } from "./build.ts";

const INDEX = "^GSPC";
const BLANK: Record<string, Value> = Object.fromEntries(MEASURES.map(({ id }) => [id, null]));
const isIndex = (symbol: string) => INDEXES.some((index) => index.symbol === symbol);

/** Some listings aren't traded in their first days, and then nothing is missing. */
const GAP = 14;
/** A file goes back two years, less a few days. */
const FULL = 2 * 365 - GAP;
/** A file that isn't full has all there is, or days were left out of it that can't be compared: Yahoo would bring those back. */
function hasOlder({ bars, firstTradeDate, fetchedAt }: History): boolean {
  const first = bars[0]?.time;
  if (first === undefined) return false;
  const isFull = daysBetween(first, fetchedAt.slice(0, 10) || bars.at(-1)!.time) > FULL;
  return isFull && (firstTradeDate === null || daysBetween(firstTradeDate, first) > GAP);
}

async function indexBars(night: Nightly, symbol: string): Promise<Bar[]> {
  const short = symbol === INDEX ? (await night.file<MarketFile>("market")).indexes[INDEX]! : await night.file<ShortBars>(`index/${symbol}`);
  return readBars(short);
}

const ofIndex = (symbol: string, bars: Bar[], fetchedAt: string): History => ({ symbol, bars, splits: [], firstTradeDate: null, fetchedAt });

async function history(night: Nightly, symbol: string): Promise<History> {
  // Most charts have the S&P 500's line, so it doesn't wait for the table either.
  if (symbol === INDEX) return { ...ofIndex(symbol, await indexBars(night, symbol), (await night.file<MarketFile>("market")).updated ?? ""), older: true };
  if (isIndex(symbol)) return { ...ofIndex(symbol, await indexBars(night, symbol), (await night.table()).updated ?? ""), older: true };
  const found = await night.stock(symbol).then((file) => historyOf(file, file.updated ?? ""), async (error: unknown) => (await fund(night, symbol, error)).prices);
  return hasOlder(found) ? { ...found, older: true } : found;
}

/** What there is of a fund, which no night has; the `error` again where it's none either. */
const fund = async (night: Nightly, symbol: string, error?: unknown) => (await loadLater()).fundOf(night, symbol, error);

/** Every measure of one stock, null where it has none. */
async function measures(night: Nightly, symbol: string): Promise<StockValues> {
  const [measured, { updated }] = await Promise.all([night.measured(symbol), night.stock(symbol)]);
  return { asOf: measured.priceDay, updated, symbol, name: measured.name, values: { ...BLANK, ...measured.values } };
}

async function numbers(night: Nightly, symbol: string) {
  const [file, index] = await Promise.all([night.stock(symbol), indexBars(night, INDEX)]);
  // Only the Numbers panel asks for it, whose script this is part of.
  const { companyNumbers } = await loadLater();
  // Its prices and the S&P 500's end on the same day, as both are of one night.
  return file.company && companyNumbers(file.company, historyOf(file, ""), index, file.receipt ?? false, night.day === null ? undefined : Date.parse(night.day));
}

/** Puts a question to the night, or to a past day of it. */
export type Ask = <T>(question: (night: Nightly) => Promise<T>) => Promise<T>;

export function makeAbout(ask: Ask) {
  const of = <T>(question: (night: Nightly, symbol: string) => Promise<T>) => (symbol: string) => ask((night) => question(night, symbol));
  return {
    measures: of(measures),
    /** By the first part of the address. */
    answers: {
      history: of(history),
      /** Undefined where the file lacks the older ones. */
      financials: of(async (night, symbol) => (await night.figures(symbol)) ?? undefined),
      /** Those there are, where the older ones are only on their way. */
      "recent-financials": of(async (night, symbol) => recentFinancials(await night.stock(symbol)) ?? undefined),
      company: of(numbers),
      owners: of(async (night, symbol) => (await night.stock(symbol)).owners),
      rated: of(async (night, symbol): Promise<Rated> => {
        const { strengthBefore, unrated } = await night.stock(symbol);
        return { before: strengthBefore, unrated: unrated ?? null };
      }),
      market: () => ask(async (night) => (await night.file<MarketFile>("market")).market),
    },
    indexQuote: (symbol: string): Promise<Quote> => ask(async (night) => quote(await indexBars(night, symbol))),
    indexRow: ({ symbol, name }: { symbol: string; name: string }): Promise<Row> =>
      ask(async (night) => {
        const [bars, { day }] = await Promise.all([indexBars(night, symbol), night.file<MarketFile>("market")]);
        return { symbol, name, ...indexFigures(bars, day), epsChange: null, salesChange: null };
      }),
    /** Null where it can't be had. The averages stay blank, as whoever checks the alerts knows none of a fund. */
    fundQuote: (night: Nightly, symbol: string): Promise<Quote> =>
      fund(night, symbol).then(({ quote }) => quote(), () => null),
    /** Of a fund, as no stock is called so. */
    fundRow: of(async (night, symbol): Promise<Row> => (await fund(night, symbol)).row()),
    /** All of an index's prices, by the week; null for a stock, whose older prices no file has. */
    whole(symbol: string): Promise<History> | null {
      if (!isIndex(symbol)) return null;
      return ask(async (night) => ofIndex(symbol, readBars(await night.file<ShortBars>(`weeks/${symbol}`)), (await night.table()).updated ?? ""));
    },
  };
}
