// The quarters of a company abroad that files yearly reports with SEC and none of a quarter: read from the releases
// it attaches to its 6-K. Which of these are results nothing says, so the ones of the right weeks are looked into.
import { fiscalQuarters } from "../shared/fiscal-quarters.ts";
import { readTables } from "../shared/html-tables.ts";
import { daysBetween } from "../shared/periods.ts";
import { provenByShares, provenIn, releaseOf, type Pairs, type Proven, type Release, type Why } from "../shared/release-abroad.ts";
import type { Figures } from "../shared/release-figures.ts";

/** One 6-K, as SEC lists it. */
export interface Filed { accn: string; filed: string; /** The day it's about, by the company. */ about: string; size: number }
/** What SEC's list of a company's filings has of each, by columns. */
export interface FiledPage { form: string[]; accessionNumber: string[]; filingDate: string[]; reportDate: string[]; size: number[] }
export type YearKnown = { end: string } & Figures;
export interface Abroad { symbol: string; cik: number; /** The newest years that SEC's data has, newest first. */ years: YearKnown[] }
/** A release, and the filing it's from. */
export interface Read extends Release { filing: string | null; /** How often the page that does so most speaks of a quarter's end. */ ofQuarters: number }

export const sixKs = (page: FiledPage): Filed[] => page.form.flatMap((form, i) =>
  (/^6-K/.test(form) ? [{ accn: page.accessionNumber[i]!, filed: page.filingDate[i]!, about: page.reportDate[i]!, size: page.size[i]! }] : []));

/** Results come out within these days of the quarter's end. */
const SOONEST = 8, LATEST = 100;
/** One of the quarter's own last day is likely the one, and else a large one. */
const ON_DAY = 5, MOST_FILINGS = 4;
export function likely(all: readonly Filed[], end: string): Filed[] {
  const isOf = (f: Filed) => Number(Math.abs(daysBetween(f.about || f.filed, end)) <= ON_DAY);
  return all.filter((f) => daysBetween(end, f.filed) >= SOONEST && daysBetween(end, f.filed) <= LATEST)
    .sort((a, b) => isOf(b) - isOf(a) || b.size - a.size);
}

/** Smaller ones are covers, larger ones whole books. */
const LEAST_SIZE = 15e3, MOST_SIZE = 6e6, MOST_DOCUMENTS = 2;
export interface Page { url: string; size: number }
/** The documents of a filing that may be a release, the largest first. Some have it in the 6-K itself. */
export function documents(index: string, folder: string): Page[] {
  const rows = readTables(index).flatMap((t) => t.rows).map((row) => row.map((c) => c.text));
  const found = rows.flatMap((cells) => {
    const file = cells.map((c) => /^[\w.-]+\.html?\b/i.exec(c)?.[0]).find(Boolean), size = Number(cells.at(-1));
    return file && cells.some((c) => /^(?:6-K|EX-99)/i.test(c)) && size >= LEAST_SIZE && size <= MOST_SIZE ? [{ file, size }] : [];
  });
  return found.sort((a, b) => b.size - a.size).slice(0, MOST_DOCUMENTS).map(({ file, size }) => ({ url: `${folder}/${file}`, size }));
}

/** So many of the other filings are looked into where the likely ones have no figures, and so many of their pages read. */
const MOST_OTHERS = 20, MOST_PAGES = 3;

const none = (): Pairs => ({ sales: [], profit: [], eps: [] });
const add = (to: Pairs, more: Pairs) => (["sales", "profit", "eps"] as const).forEach((what) => to[what].push(...more[what]));

export const isEmpty = ({ pairs }: Release) => !pairs.sales.length && !pairs.profit.length && !pairs.eps.length;

/** "for the three months ended", in the text and over the columns. */
const ofQuarters = (html: string) => (html.replace(/<[^>]*>|&nbsp;|&#160;/g, " ").match(/\b(?:three\s+months|quarter)\s+end(?:ed|ing)\b/gi) ?? []).length;

/** What the filings of the weeks after a quarter say of it. `text` fetches a page. */
export async function readRelease(cik: number, filings: readonly Filed[], end: string, text: (url: string) => Promise<string>): Promise<Read> {
  const read: Read = { end, pairs: none(), nine: none(), half: none(), filing: null, ofQuarters: 0 };
  const folderOf = ({ accn }: Filed) => `https://www.sec.gov/Archives/edgar/data/${cik}/${accn.replaceAll("-", "")}`, indexOf = (f: Filed) => `${folderOf(f)}/${f.accn}-index.htm`;
  const pagesOf = async (f: Filed) => documents(await text(indexOf(f)), folderOf(f)).map((page) => ({ ...page, index: indexOf(f) }));
  async function take({ url, index }: Page & { index: string }) {
    const html = await text(url), { pairs, nine, half } = releaseOf(readTables(html), end);
    add(read.pairs, pairs);
    add(read.nine, nine);
    add(read.half!, half!);
    read.ofQuarters = Math.max(read.ofQuarters, ofQuarters(html));
    if (read.pairs.sales.length) read.filing ??= index;
  }
  const all = likely(filings, end), first = all.slice(0, MOST_FILINGS);
  for (const filing of first) {
    for (const page of await pagesOf(filing)) await take(page);
    if (read.pairs.sales.length && read.pairs.profit.length) return read;
  }
  if (!isEmpty(read)) return read;
  // A filing's size counts its pictures. A notice of each day with a large one hides the release, whose text is longer.
  const others: (Page & { index: string })[] = [];
  for (const filing of all.slice(MOST_FILINGS, MOST_FILINGS + MOST_OTHERS)) others.push(...await pagesOf(filing));
  for (const page of others.sort((a, b) => b.size - a.size).slice(0, MOST_PAGES)) {
    await take(page);
    if (!isEmpty(read)) break;
  }
  return read;
}

/** Whoever has no figures of a quarter in these reports by half-years, or in pictures. */
const ENOUGH = 2;

const YEAR = 365.25, NEAR = 12;
/** Whether a day is the middle of a fiscal year, by the end of any. */
const isMiddle = (end: string, yearEnd: string) => Math.abs((((daysBetween(yearEnd, end) % YEAR) + YEAR) % YEAR) - YEAR / 2) <= NEAR;

/** A report of a half-year speaks of a quarter's end now and then. One that gives quarters in a form that can't be read does so more often. */
const OFTEN = 3;
/** Whether a company reports by half-years: a release has figures of six months, and none has or speaks of a quarter's. */
export const isByHalves = (releases: readonly Read[]) =>
  releases.every((r) => isEmpty(r) && r.ofQuarters < OFTEN) && releases.some(({ half }) => half && half.sales.length + half.profit.length > 0);

/** Each year's quarters are in the releases of the four quarters after it, or in their own. Newest first, and where two have nothing only that of the half-year besides. */
export async function releasesOf({ cik, years }: Pick<Abroad, "cik" | "years">, filings: readonly Filed[], text: (url: string) => Promise<string>, today: string): Promise<Read[]> {
  const read: Read[] = [];
  if (!years.length) return read;
  const ends = fiscalQuarters(years[0]!.end, today, SOONEST + 7, 4 * years.length);
  for (const end of ends) {
    read.push(await readRelease(cik, filings, end, text));
    if (read.length === ENOUGH && read.every(isEmpty)) {
      const middle = ends.slice(ENOUGH).find((e) => isMiddle(e, years[0]!.end));
      if (middle && !ends.slice(0, ENOUGH).some((e) => isMiddle(e, years[0]!.end))) read.push(await readRelease(cik, filings, middle, text));
      break;
    }
  }
  return read;
}

export type Found = Record<keyof Figures, Proven | Why | "no total" | "doesn't fit the shares">;

/** The number of shares, as profit and earnings per share have it, stays about the same within a year. */
const SHARES_OFF = 1.25, TELLING_EPS = 0.05;
/** A row of one branch or country may add up to the year by chance. Its profit then belongs to another number of shares. */
function fitsShares(profit: Proven, eps: Proven, year: YearKnown): boolean {
  if (!year.profit || !year.eps) return true;
  const usual = year.profit / year.eps;
  return profit.quarters.every(({ end, now }) => {
    const own = eps.quarters.find((q) => q.end === end)?.now;
    if (own === undefined || Math.abs(own) < TELLING_EPS) return true;
    const off = now / own / usual;
    return off >= 1 / SHARES_OFF && off <= SHARES_OFF;
  });
}

/** The figures of the four quarters after a year, as far as that year's own quarters are proven. */
export function foundIn(releases: readonly Release[], year: YearKnown): Found {
  const { end, sales } = year;
  const of = (what: keyof Figures, total: number | null, scale?: number) => (total === null ? "no total" : provenIn(releases, { end, total }, what, scale));
  const first = of("sales", sales), scale = typeof first === "string" ? undefined : first.scale;
  const profit = of("profit", year.profit, scale), byYear = of("eps", year.eps, scale);
  const eps = typeof byYear === "string" && typeof profit !== "string" && year.profit && year.eps ? provenByShares(releases, profit, year.profit / year.eps) ?? byYear : byYear;
  const isOff = typeof profit !== "string" && typeof eps !== "string" && !fitsShares(profit, eps, year);
  return { sales: first, profit: isOff ? "doesn't fit the shares" : profit, eps };
}
