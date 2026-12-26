// The ready-made files of one night, and what happens when the night changes while the page is open.
import { readTable, type ShortTable, type Table } from "../shared/files.ts";
import { financialsOf, type EtfsFile, type StockFile } from "../shared/ready.ts";
import type { Financials } from "../shared/types.ts";
import { Refused } from "./own.ts";

/**
 * Fetches one file by its name, and says so with a `Refused` of 404 where there is none. All are of the
 * same night, until "first" is asked for again, which is then of the newest.
 */
export type GetFile = (name: string) => Promise<unknown>;

/** So often a question begins again where the night changes under it. */
const TRIES = 3;
/** Files of single stocks that are held; the page and the browser keep what they need of them themselves. */
const STOCKS = 8;

/** The files are of different nights, or those of this night are gone. */
class Moved extends Error {}

/** What all answers are read from: a night's files, or those cut back to a past day (past-night.ts). */
export interface Nightly {
  /** The past day it is of; null for the night itself. */
  readonly day: string | null;
  file<T>(name: string): Promise<T>;
  stock(symbol: string): Promise<StockFile>;
  /** Every measure of one stock. */
  measured(symbol: string): Promise<StockFile["measured"]>;
  /** All quarters and years; null where the file lacks the older ones. */
  figures(symbol: string): Promise<Financials | null>;
  table(): Promise<Table>;
  columns(name: string): Promise<Table["columns"]>;
  /** The exchange-traded funds; null where the night has no list of them. */
  etfs(): Promise<EtfsFile | null>;
}

/** What has been read of one night. */
export class Night implements Nightly {
  readonly day = null;
  #get: GetFile;
  #files = new Map<string, Promise<unknown>>();
  #first: Promise<Table> | null = null;
  /** The stocks, once the first part is there. */
  #symbols: readonly string[] | null = null;
  #etfs: Promise<EtfsFile | null> | null = null;

  constructor(get: GetFile) {
    this.#get = get;
  }

  /** Once for each file; one that failed is asked for again the next time. */
  #file<T>(name: string): Promise<T> {
    const held = this.#files.get(name);
    if (held) return held as Promise<T>;
    const asked = this.#get(name) as Promise<T>;
    this.#files.set(name, asked);
    asked.catch(() => this.#files.delete(name));
    return asked;
  }

  /** A file that each night has: where it is missing, the night is over. */
  file<T>(name: string): Promise<T> {
    return this.#file<T>(name).catch((error: unknown) => {
      throw error instanceof Refused && error.status === 404 ? new Moved() : error;
    });
  }

  /** Whatever becomes of it, the stocks are there without: a night without the file isn't over. */
  etfs() {
    return (this.#etfs ??= this.#file<EtfsFile>("etfs").catch((error: unknown) => {
      if (!(error instanceof Refused && error.status === 404)) this.#etfs = null;
      return null;
    }));
  }

  /** It doesn't wait for the first part, which is some forty times as large: whoever opens a link sees the stock first. */
  async stock(symbol: string): Promise<StockFile> {
    const unknown = () => new Refused(404, `There are no prices of ${symbol}`);
    if (symbol.startsWith("^") || this.#symbols?.includes(symbol) === false) throw unknown();
    const name = `stock/${symbol}`, held = [...this.#files.keys()].filter((other) => other.startsWith("stock/") && other !== name);
    if (held.length >= STOCKS) this.#files.delete(held[0]!);
    try {
      return await this.#file<StockFile>(name);
    } catch (error) {
      if (!(error instanceof Refused && error.status === 404)) throw error;
      throw (await this.table()).symbols.includes(symbol) ? new Moved() : unknown();
    }
  }

  async measured(symbol: string) {
    return (await this.stock(symbol)).measured;
  }

  async figures(symbol: string) {
    return financialsOf(await this.stock(symbol));
  }

  /** The first part has the stocks, the ratings and the usual columns. The others' columns are added to it. */
  table(): Promise<Table> {
    this.#first ??= this.#file<ShortTable>("first").then((short) => {
      const table = readTable(short);
      this.#symbols = table.symbols;
      return table;
    });
    this.#first.catch(() => { this.#first = null; });
    return this.#first;
  }

  /**
   * The columns are put together by their place, and one new stock moves all places after it. So a
   * file of another night would show one stock's figure beside another's name.
   */
  async columns(name: string): Promise<Table["columns"]> {
    const { updated } = await this.table();
    const short = await this.file<ShortTable>(name);
    if (short.updated !== updated) throw new Moved();
    return readTable(short).columns;
  }
}

/** Asks of the night that the page has, or of a newer one where that is over. */
export function byNight(get: GetFile) {
  let night = new Night(get);
  return async function ask<T>(question: (night: Night) => Promise<T>): Promise<T> {
    for (let i = 0; i < TRIES; i++) {
      const asked = night;
      try {
        return await question(asked);
      } catch (error) {
        if (!(error instanceof Moved)) throw error;
        // Another question may have begun the new night already.
        if (night === asked) night = new Night(get);
        // By this question the newest night is found.
        await night.table();
      }
    }
    throw new Error("The figures are just being replaced. Please try again in a moment.");
  };
}
