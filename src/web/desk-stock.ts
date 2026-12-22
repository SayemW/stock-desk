// What the page asks about one stock or an index, read out of its ready-made file.
import { companyNumbers } from "../shared/company-numbers.ts";
import { readBars, type ShortBars } from "../shared/files.ts";
import { INDEXES } from "../shared/market.ts";
import { daysBetween } from "../shared/periods.ts";
import { financialsOf, historyOf, type MarketFile } from "../shared/ready.ts";
import { priceFigures } from "../shared/series.ts";
import type { Rated } from "../shared/strength.ts";
import type { Bar, Financials, History, Row } from "../shared/types.ts";
import { NotInFiles, type byNight, type Night } from "./night.ts";

const INDEX = "^GSPC";
const isIndex = (symbol: string) => INDEXES.some((index) => index.symbol === symbol);

/** Some listings aren't traded in their first days, and then nothing is missing. */
const GAP = 14;
/** A file goes back two years, less a few days. */
const FULL = 2 * 365 - GAP;
/** Where the first day isn't known, a file that isn't full has all there is. */
function hasOlder({ bars, firstTradeDate }: History): boolean {
  const first = bars[0]?.time;
  if (first === undefined) return false;
  return firstTradeDate === null ? daysBetween(first, bars.at(-1)!.time) > FULL : daysBetween(firstTradeDate, first) > GAP;
}

async function indexBars(night: Night, symbol: string): Promise<Bar[]> {
  const short = symbol === INDEX ? (await night.file<MarketFile>("market")).indexes[INDEX]! : await night.file<ShortBars>(`index/${symbol}`);
  return readBars(short);
}

const ofIndex = (symbol: string, bars: Bar[], fetchedAt: string): History => ({ symbol, bars, splits: [], firstTradeDate: null, fetchedAt });

async function history(night: Night, symbol: string): Promise<History> {
  const { updated } = await night.table(), at = updated ?? "";
  if (isIndex(symbol)) return { ...ofIndex(symbol, await indexBars(night, symbol), at), older: true };
  const found = historyOf(await night.stock(symbol), at);
  return hasOlder(found) ? { ...found, older: true } : found;
}

async function numbers(night: Night, symbol: string) {
  const [file, index] = await Promise.all([night.stock(symbol), indexBars(night, INDEX)]);
  // Its prices and the S&P 500's end on the same day, as both are of one night.
  return file.company && companyNumbers(file.company, historyOf(file, ""), index, file.receipt ?? false);
}

async function figures(night: Night, symbol: string): Promise<Financials> {
  const found = financialsOf(await night.stock(symbol));
  if (!found) throw new NotInFiles();
  return found;
}

export function makeAbout(ask: ReturnType<typeof byNight>) {
  const of = <T>(question: (night: Night, symbol: string) => Promise<T>) => (symbol: string) => ask((night) => question(night, symbol));
  return {
    /** By the first part of the address. */
    answers: {
      history: of(history),
      financials: of(figures),
      company: of(numbers),
      rated: of(async (night, symbol): Promise<Rated> => {
        const { strengthBefore, unrated } = await night.stock(symbol);
        return { before: strengthBefore, unrated: unrated ?? null };
      }),
      market: () => ask(async (night) => (await night.file<MarketFile>("market")).market),
    },
    indexRow: ({ symbol, name }: { symbol: string; name: string }): Promise<Row> =>
      ask(async (night) => ({ symbol, name, ...priceFigures(await indexBars(night, symbol)), epsChange: null, salesChange: null })),
    /** All of an index's prices, by the week; null for a stock, whose older prices no file has. */
    whole(symbol: string): Promise<History> | null {
      if (!isIndex(symbol)) return null;
      return ask(async (night) => ofIndex(symbol, readBars(await night.file<ShortBars>(`weeks/${symbol}`)), (await night.table()).updated ?? ""));
    },
  };
}
