// The ready-made files of one night, and what happens when the night changes while the page is open.
import { readTable, type ShortTable, type Table } from "../shared/files.ts";
import type { StockFile } from "../shared/ready.ts";
import { Refused } from "./own.ts";

/**
 * Fetches one file by its name, and says so with a `Refused` of 404 where there is none. "first" is of
 * the newest night, and every other file of the same night as the "first" fetched last.
 */
export type GetFile = (name: string) => Promise<unknown>;

/** So often a question begins again where the night changes under it. */
const TRIES = 3;
/** Files of single stocks that are held; the page and the browser keep what they need of them themselves. */
const STOCKS = 8;

/** The files are of different nights, or those of this night are gone. */
class Moved extends Error {}

/** This one the files don't have, and the server is asked. */
export class NotInFiles extends Error {}

/** What has been read of one night. */
export class Night {
  #get: GetFile;
  #files = new Map<string, Promise<unknown>>();
  #first: Promise<Table> | null = null;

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
  async file<T>(name: string): Promise<T> {
    // Which night it is, the first part says.
    await this.table();
    return this.#file<T>(name).catch((error: unknown) => {
      throw error instanceof Refused && error.status === 404 ? new Moved() : error;
    });
  }

  async stock(symbol: string): Promise<StockFile> {
    if (!(await this.table()).symbols.includes(symbol)) throw new Refused(404, `There are no prices of ${symbol}`);
    const name = `stock/${symbol}`, held = [...this.#files.keys()].filter((other) => other.startsWith("stock/") && other !== name);
    if (held.length >= STOCKS) this.#files.delete(held[0]!);
    return this.file<StockFile>(name);
  }

  /** The first part has the stocks, the ratings and the usual columns. The others' columns are added to it. */
  table(): Promise<Table> {
    this.#first ??= this.#file<ShortTable>("first").then(readTable);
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
      }
    }
    throw new Error("The figures are just being replaced. Please try again in a moment.");
  };
}
