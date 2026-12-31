// The ready-made files besides the tables: one for each stock, and one for the market. What the page
// asks a server for about a stock is read out of its file. See docs/ready-made.md.
import { readBars, shortBars, type ShortBars } from "./files.ts";
import { parseKey } from "./measures.ts";
import type { TableValues } from "./measure-types.ts";
import { allFigures } from "./older-figures.ts";
import type { OwnersShown } from "./owners.ts";
import type { CompanyFile } from "./past-company.ts";
import type { Rated } from "./strength.ts";
import type { Bar, Etf, Financials, History, Market, SymbolInfo } from "./types.ts";

/** How the name of a set begins that one's own computer makes. */
export const HOME = "home-";

/**
 * The number of the form that the files have, which a night carries in its name. It goes up when this code couldn't do
 * with the files of the code before, or that one with these: page and night then change over together (docs/ready-made.md).
 */
export const FORM = 1;
/**
 * As in 2026-12-24-f1-2026-12-26T095934123Z: the session, and the whole moment at which the set was made. Never given twice: a browser
 * keeps the files of a set for good, and one session is made again each morning until the next, so on several days at the same minute.
 */
export const nameOfNight = (day: string, made: Date) => `${day}-f${FORM}-${made.toISOString().replaceAll(":", "").replace(".", "")}`;
/** What the upload takes for a night's name, and the host for the one in an address. The longest has 30 characters behind the day. */
export const NIGHT_NAME = /^\d{4}-\d\d-\d\d-[\w-]{1,40}$/;
/** At the end of a night's name: it was made before the morning, so it's made once more then: Yahoo goes on mending volumes, highs and lows for hours, and lists some splits late. */
export const AGAIN = "-again";
/** At the end of a night's name: its prices are the session's and its figures those of the release before, so the whole one is still to come. */
export const EARLY = "-early";
/** At the end of a night's name: made minutes after the bell with few questions, so no volume of its day is known. The early one comes in its place. */
export const FIRST = "-first";
/** The first nights had none in their names. */
export const formOf = (night: string) => Number(/^(?:home-)?\d{4}-\d\d-\d\d-f(\d+)-/.exec(night)?.[1] ?? 1);

export interface StockFile extends SymbolInfo, CompanyFile {
  /** When the figures of the whole set were ready, as the tables say too. */
  updated: string | null;
  bars: ShortBars;
  splits: History["splits"];
  /** Null where they weren't fetched, which isn't the same as none paid. */
  dividends: NonNullable<History["dividends"]> | null;
  firstTrade: string | null;
  /** As in `History`. */
  wasCut?: true;
  /** The day of the latest results, which may be out before their figures are. */
  announced: string | null;
  /** Every measure of the stock, ratings included, as the table has them. */
  measured: TableValues["rows"][number];
  /** As the Owners panel shows them. */
  owners: OwnersShown;
  /** The RS Rating on some earlier days, the latest first. */
  strengthBefore: Rated["before"];
  /** Why it has no rating for its earnings. */
  unrated?: string;
}

/** Two years, as everything over all stocks looks at. The older bars are asked for when somebody looks at them. */
export function stockFile(file: Omit<StockFile, "bars"> & { bars: History["bars"] }): StockFile {
  return { ...file, bars: shortBars(file.bars) };
}

/** A price of 0 at the open says that it isn't known, as for a day from the short answer. The page takes NaN for that, and draws no line from 0. */
const opened = (bar: Bar): Bar => (bar.open ? bar : { ...bar, open: NaN });

export const historyOf = ({ symbol, bars, splits, dividends, firstTrade, wasCut }: StockFile, fetchedAt: string): History =>
  ({ symbol, bars: readBars(bars).map(opened), splits, ...(dividends && { dividends }), firstTradeDate: firstTrade, fetchedAt, ...(wasCut && { wasCut }) });

/** All quarters and years, as the panel shows them. Null where the older ones aren't stored yet: then the server is asked. */
export function financialsOf({ company, older }: Pick<StockFile, "company" | "older">): Financials | null {
  if (!company) return { quarters: [], years: [], note: "SEC's data has no figures for this stock." };
  return older && allFigures(company, older);
}

/** The quarters and years the company is stored with, where those before them aren't in the file; else null. */
export const recentFinancials = ({ company, older }: Pick<StockFile, "company" | "older">): Financials | null =>
  company && !older && company.years.length + company.quarters.length ? allFigures(company, null) : null;

export interface MarketFile {
  /** The session that the whole set is of. */
  day: string;
  updated: string | null;
  market: Market;
  /** Two years of the S&P 500. The other indexes have a file each, as `ShortBars`: "index/^IXIC". */
  indexes: Record<string, ShortBars>;
}

/** Of each stock its last close, the means of its latest 49 and 199 closes, and its splits of the last year. */
export interface KnownFile {
  day: string;
  stocks: Record<string, [close: number, mean49: number | null, mean199: number | null, splits?: [date: string, ratio: number][]]>;
}

/** The exchange-traded funds and notes, a list for each field. No price: those are asked for when somebody opens one. */
export interface EtfsFile { symbols: string[]; names: string[]; exchanges: string[] }
export const etfsFile = (all: readonly Etf[]): EtfsFile => ({ symbols: all.map((e) => e.symbol), names: all.map((e) => e.name), exchanges: all.map((e) => e.exchange) });

/** The lengths there is a file for, in sessions and in months. A week is five sessions. */
const LENGTHS = {
  changeOver: {
    d: [1, 2, 3, 4, 5, 10, 15, 20, 21, 25, 30, 40, 50, 60, 63, 65, 75, 90, 100, 120, 126, 130, 150, 180, 200, 250, 252, 260, 300, 350, 400, 500],
    m: [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 15, 18, 21, 24],
  },
  vsAverage: { d: [5, 8, 10, 15, 20, 21, 25, 30, 40, 50, 60, 65, 75, 100, 120, 125, 150, 200, 250, 300], m: [] },
} as const;

/** The name of the file that a measure over a period is in, as "changeOver-20d"; null where none is made. */
export function lengthName(key: string): string | null {
  const asked = parseKey(key), lengths = LENGTHS[asked?.measure.id as keyof typeof LENGTHS];
  if (!asked?.measure.period || !lengths) return null;
  const unit = asked.unit === "m" ? "m" : "d", n = asked.unit === "w" ? 5 * asked.n : asked.n;
  return (lengths[unit] as readonly number[]).includes(n) ? `${asked.measure.id}-${n}${unit}` : null;
}

/** Every such file's name, with the measure it holds. */
export const LENGTH_FILES: readonly { name: string; key: string }[] = Object.entries(LENGTHS).flatMap(([id, units]) =>
  Object.entries(units).flatMap(([unit, lengths]) => (lengths as readonly number[]).map((n) => ({ name: `${id}-${n}${unit}`, key: `${id}:${n}:${unit}` }))));
