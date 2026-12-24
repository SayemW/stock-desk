// A night's files cut back to a past day. It is read like a night, so all that answers from one also
// answers for that day (desk.ts), and nothing from after it can get into an answer.
import { announcedBy, companyOn, historyOn } from "../shared/as-of.ts";
import { readBars, shortBars, type ShortBars, type Table } from "../shared/files.ts";
import { MEASURES } from "../shared/measures.ts";
import { allFigures } from "../shared/older-figures.ts";
import { readPast, type PastFile, type SplitsFile } from "../shared/ready-past.ts";
import { financialsOf, historyOf, type MarketFile, type StockFile } from "../shared/ready.ts";
import { shownOn } from "../shared/shown-eps.ts";
import { fromTable, values } from "../shared/stocks.ts";
import type { Company, Financials } from "../shared/types.ts";
import type { Night, Nightly } from "./night.ts";
import { Refused } from "./own.ts";

/** The files don't have it for a past day. One's own computer may still work it out. */
export class NotKept extends Error {}

/** Where the files of past days come from. */
export interface PastFiles {
  get(day: string): Promise<PastFile>;
  /** Whether a server there works out what the files don't have. */
  near: boolean;
}

const cut = (bars: ShortBars, day: string) => shortBars(readBars(bars).filter((b) => b.time <= day));
const IDS = MEASURES.map((m) => m.id);

/** The quarters and years that were out by that day, the older ones too. Null where the file lacks those. */
export function figuresOn({ company, older }: Pick<StockFile, "company" | "older">, day: string): Financials | null {
  if (!company || !older) return financialsOf({ company, older });
  const all = allFigures(company, older), { quarters, years } = shownOn(companyOn({ ...company, quarters: all.quarters, years: all.years }, day), day);
  return { ...all, quarters, years, missing: all.missing?.filter((m) => m.filed <= day) };
}

export class PastNight implements Nightly {
  readonly day: string;
  #night: Night;
  #files: PastFiles;
  #past: Promise<PastFile> | null = null;
  #table: Promise<Table> | null = null;

  constructor(night: Night, day: string, files: PastFiles) {
    this.#night = night;
    this.day = day;
    this.#files = files;
  }

  #file(): Promise<PastFile> {
    this.#past ??= this.#files.get(this.day).catch((error: unknown) => {
      this.#past = null;
      throw error instanceof Refused && error.status === 404 ? new Refused(404, "The prices of that day aren't there") : error;
    });
    return this.#past;
  }

  table(): Promise<Table> {
    this.#table ??= Promise.all([this.#file(), this.#night.file<SplitsFile>("splits")]).then(([past, splits]) => readPast(past, splits));
    this.#table.catch(() => { this.#table = null; });
    return this.#table;
  }

  /** All its columns are in the one file, so there are none to add. */
  async columns(name: string): Promise<Table["columns"]> {
    if (name !== "table" && this.#files.near) throw new NotKept();
    return {};
  }

  /** Only what is known to be cut is given out. */
  async file<T>(name: string): Promise<T> {
    const { day } = this;
    if (name === "reports") return (await this.#file()).reports as T;
    if (name === "market") {
      const file = await this.#night.file<MarketFile>(name);
      const indexes = Object.fromEntries(Object.entries(file.indexes).map(([symbol, bars]) => [symbol, cut(bars, day)]));
      return { ...file, day, market: { ...file.market, days: file.market.days.filter((d) => d.date <= day) }, indexes } as T;
    }
    if (name.startsWith("index/")) return cut(await this.#night.file<ShortBars>(name), day) as T;
    throw new NotKept("This can't be shown for a past day.");
  }

  async stock(symbol: string): Promise<StockFile> {
    const file = await this.#night.stock(symbol), { day } = this;
    const { bars, dividends = null } = historyOn(historyOf(file, ""), day);
    if (!bars.length) throw new Refused(404, `${symbol} wasn't traded yet`);
    const company: Company | null = file.company && shownOn(companyOn(file.company, day), day);
    // Left out is what isn't known of then: the older figures and all measures are asked for by themselves (below).
    return { ...file, bars: shortBars(bars), dividends, company, older: null, announced: announcedBy(file.announced, day), strengthBefore: [], unrated: undefined,
      measured: { symbol, name: file.name, values: {}, priceDay: day, partial: false, before: null } };
  }

  /** Every measure of one stock then. */
  async measured(symbol: string): Promise<StockFile["measured"]> {
    const [found] = values(fromTable(await this.table()), { symbols: [symbol], ids: IDS }).rows;
    if (!found) throw new Refused(404, `There are no stored prices of ${symbol} by ${this.day}`);
    return found;
  }

  /** Which there are, and nothing of any day. */
  etfs = () => this.#night.etfs();

  async figures(symbol: string): Promise<Financials | null> {
    return figuresOn(await this.#night.stock(symbol), this.day);
  }
}
