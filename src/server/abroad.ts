// The quarters of a company abroad that files yearly reports with SEC and none of a quarter: read from the releases
// it attaches to its 6-K. Which of these are results nothing says, so the ones of the right weeks are looked into.
import { fiscalQuarters } from "../shared/fiscal-quarters.ts";
import { readTables } from "../shared/html-tables.ts";
import { daysBetween } from "../shared/periods.ts";
import { provenIn, releaseOf, type Pairs, type Proven, type Release, type Why } from "../shared/release-abroad.ts";
import type { Figures } from "../shared/release-figures.ts";

/** One 6-K, as SEC lists it. */
export interface Filed { accn: string; filed: string; /** The day it's about, by the company. */ about: string; size: number }
/** What SEC's list of a company's filings has of each, by columns. */
export interface FiledPage { form: string[]; accessionNumber: string[]; filingDate: string[]; reportDate: string[]; size: number[] }
export type YearKnown = { end: string } & Figures;
export interface Abroad { symbol: string; cik: number; /** The newest years that SEC's data has, newest first. */ years: YearKnown[] }
/** A release, and the filing it's from. */
export interface Read extends Release { filing: string | null }

export const sixKs = (page: FiledPage): Filed[] => page.form.flatMap((form, i) =>
  (/^6-K/.test(form) ? [{ accn: page.accessionNumber[i]!, filed: page.filingDate[i]!, about: page.reportDate[i]!, size: page.size[i]! }] : []));

/** Results come out within these days of the quarter's end. */
const SOONEST = 8, LATEST = 100;
/** One of the quarter's own last day is likely the one, and else a large one. */
const ON_DAY = 5, MOST_FILINGS = 4;
export function likely(all: readonly Filed[], end: string): Filed[] {
  const isOf = (f: Filed) => Number(Math.abs(daysBetween(f.about || f.filed, end)) <= ON_DAY);
  return all.filter((f) => daysBetween(end, f.filed) >= SOONEST && daysBetween(end, f.filed) <= LATEST)
    .sort((a, b) => isOf(b) - isOf(a) || b.size - a.size).slice(0, MOST_FILINGS);
}

/** Smaller ones are covers, larger ones whole books. */
const LEAST_SIZE = 15e3, MOST_SIZE = 6e6, MOST_DOCUMENTS = 2;
/** The documents of a filing that may be a release, the largest first. Some have it in the 6-K itself. */
export function documents(index: string, folder: string): string[] {
  const rows = readTables(index).flatMap((t) => t.rows).map((row) => row.map((c) => c.text));
  const found = rows.flatMap((cells) => {
    const file = cells.map((c) => /^[\w.-]+\.html?\b/i.exec(c)?.[0]).find(Boolean), size = Number(cells.at(-1));
    return file && cells.some((c) => /^(?:6-K|EX-99)/i.test(c)) && size >= LEAST_SIZE && size <= MOST_SIZE ? [{ file, size }] : [];
  });
  return found.sort((a, b) => b.size - a.size).slice(0, MOST_DOCUMENTS).map(({ file }) => `${folder}/${file}`);
}

const none = (): Pairs => ({ sales: [], profit: [], eps: [] });
const add = (to: Pairs, more: Pairs) => (["sales", "profit", "eps"] as const).forEach((what) => to[what].push(...more[what]));

/** What the filings of the weeks after a quarter say of it. `text` fetches a page. */
export async function readRelease(cik: number, filings: readonly Filed[], end: string, text: (url: string) => Promise<string>): Promise<Read> {
  const read: Read = { end, pairs: none(), nine: none(), filing: null };
  for (const { accn } of likely(filings, end)) {
    const folder = `https://www.sec.gov/Archives/edgar/data/${cik}/${accn.replaceAll("-", "")}`, index = `${folder}/${accn}-index.htm`;
    for (const url of documents(await text(index), folder)) {
      const { pairs, nine } = releaseOf(readTables(await text(url)), end);
      add(read.pairs, pairs);
      add(read.nine, nine);
    }
    if (read.pairs.sales.length) read.filing ??= index;
    if (read.pairs.sales.length && read.pairs.profit.length) break;
  }
  return read;
}

/** Each year's quarters are in the releases of the four quarters after it, or in their own. */
export async function releasesOf({ cik, years }: Pick<Abroad, "cik" | "years">, filings: readonly Filed[], text: (url: string) => Promise<string>, today: string): Promise<Read[]> {
  const read: Read[] = [];
  if (!years.length) return read;
  for (const end of fiscalQuarters(years[0]!.end, today, SOONEST + 7, 4 * years.length)) read.push(await readRelease(cik, filings, end, text));
  return read;
}

export type Found = Record<keyof Figures, Proven | Why | "no total">;
/** The figures of the four quarters after a year, as far as that year's own quarters are proven. */
export function foundIn(releases: readonly Release[], { end, sales, profit, eps }: YearKnown): Found {
  const of = (what: keyof Figures, total: number | null, scale?: number) => (total === null ? "no total" : provenIn(releases, { end, total }, what, scale));
  const first = of("sales", sales), scale = typeof first === "string" ? undefined : first.scale;
  return { sales: first, profit: of("profit", profit, scale), eps: of("eps", eps, scale) };
}
