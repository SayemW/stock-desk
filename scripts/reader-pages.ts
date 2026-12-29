// Fetches the results releases that two readers are to be compared over, for `reader-count.ts`. For a trial only:
//   DATA_DIR=<store of releases-all> SEC_CONTACT=<address> [MINUTES=150] [COMPANIES="KKR OWL"] node scripts/reader-pages.ts COMPANIES.sqlite PAGES
// Of each company the newest quarter's, and all of the years a rating needs where another reader may find more in it.
// With COMPANIES only those, each with all of its releases. Where all are read, the official figures of all years come along,
// as the published ones have nine quarters, and a growth over three years needs twice as many.
// The pages stay on the machine it runs on. The log is public: it gives counts, and never an error's own text.
import { createHash } from "node:crypto";
import { appendFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { gunzipSync, gzipSync } from "node:zlib";
import { SEC_CONTACT } from "../src/server/config.ts";
import { HttpError } from "../src/server/fetch.ts";
import { announcements, exhibits, fetchText, quarterOf, type Filing } from "../src/server/releases.ts";
import { REACH } from "../src/server/release-growth.ts";
import { companyFinancials, fetchFacts } from "../src/server/sec.ts";
import { textOf } from "../src/shared/html-tables.ts";
import type { Company, Period } from "../src/shared/types.ts";

/** As many filings of a quarter and exhibits of a filing as the reader looks at. */
const FILINGS = 3, EXHIBITS = 3;
const WORKERS = 4;
/** So many failures one after another, and SEC doesn't want to be asked just now. */
const TOO_MANY = 40;

/** SEC refuses, and not only this page: then nobody asks on. */
export const isRefusal = (error: unknown) => error instanceof HttpError && [403, 429].includes(error.status);

/** What a release may call adjusted earnings per share, in any reader's eyes. */
const SPEAKS = /\b(?:adjusted|non-?\s?gaap|core|normali[sz]ed|distributable|realized income|ANI|DE)\b[^;]{0,120}\bper\b[^.;:]{0,30}\bshare/i;
/** What the readers so far leave out on purpose, so that a figure they have may change too. */
const LEFT_OUT = /\bdistributable earnings\b|\bafter-tax realized income\b|\bANI per\b|\bDE per\b/;

export interface Listed { symbol: string; cik: number; filings: Filing[]; /** Whether every release is there, not only the newest quarter's. */ whole: boolean; figures?: Figures }
/** The official figures that a release is read by. */
export type Figures = { quarters: readonly Period[]; years: readonly Period[] };

const pathOf = (folder: string, url: string) => join(folder, `${createHash("sha1").update(url).digest("hex")}.gz`);
export const pageIn = (folder: string) => async (url: string): Promise<string> => gunzipSync(readFileSync(pathOf(folder, url))).toString();

/** Fetches a page once and puts it by. */
const keeping = (folder: string, fetched: (url: string) => Promise<string>) => async (url: string): Promise<string> => {
  if (existsSync(pathOf(folder, url))) return pageIn(folder)(url);
  const text = await fetched(url);
  writeFileSync(pathOf(folder, url), gzipSync(text));
  return text;
};

/** Whether another reader could find in these pages what the one in use, which has `full` pairs or not, didn't. */
export function mayDiffer(pages: readonly string[], full: boolean): boolean {
  return pages.map(textOf).some((text) => new RegExp(LEFT_OUT.source, "i").test(text) || (!full && SPEAKS.test(text)));
}

async function pagesOf({ cik, filings }: Pick<Listed, "cik" | "filings">, text: (url: string) => Promise<string>): Promise<string[]> {
  const pages: string[] = [];
  for (const { accn } of filings) {
    const folder = `https://www.sec.gov/Archives/edgar/data/${cik}/${accn.replaceAll("-", "")}`;
    for (const url of exhibits(await text(`${folder}/${accn}-index.htm`), folder).slice(0, EXHIBITS)) pages.push(await text(url));
  }
  return pages;
}

export interface Known { symbol: string; cik: number; ends: string[]; /** Whether the reader in use has a figure and the one of the year before for its newest quarter. */ full: boolean; /** Named by hand, so that all is read. */ named?: boolean }
interface From { filings(cik: number): Promise<Filing[]>; text(url: string): Promise<string>; figures(symbol: string): Promise<Figures> }

/** The filings by the quarter they are of, newest first, no more of each than the reader looks at. */
const inQuarters = (all: Filing[], ends: string[]) => [...Map.groupBy(all, (f) => quarterOf(f.filed, ends))]
  .flatMap(([end, of]) => (end ? [{ end, of: of.slice(0, FILINGS) }] : [])).sort((a, b) => b.end.localeCompare(a.end));

/** Fetches what is needed of one company; null where it has no release. */
export async function gather({ symbol, cik, ends, full, named = false }: Known, folder: string, source: From): Promise<Listed | null> {
  const text = keeping(folder, source.text), all = await source.filings(cik), [newest] = inQuarters(all, ends);
  if (!newest) return null;
  if (!named && !mayDiffer(await pagesOf({ cik, filings: newest.of }, text), full)) return { symbol, cik, filings: newest.of, whole: false };
  const found = await source.figures(symbol), figures = { quarters: found.quarters, years: found.years };
  const filings = inQuarters(all, figures.quarters.map((q) => q.end)).flatMap(({ of }) => of);
  await pagesOf({ cik, filings }, text);
  return { symbol, cik, filings, whole: true, figures };
}

function* companies(file: string, data: string): Generator<Known> {
  const kept = new DatabaseSync(join(data, "stock-desk.sqlite"), { readOnly: true }).prepare("SELECT data FROM adjusted WHERE symbol = ?");
  for (const row of new DatabaseSync(file, { readOnly: true }).prepare("SELECT symbol, data FROM companies WHERE data IS NOT NULL ORDER BY symbol").iterate()) {
    const symbol = String(row.symbol), said = kept.get(symbol), rows = said ? (JSON.parse(String(said.data)) as { rows: { filing: string | null; adjusted: { now: number | null; before: number | null } }[] }).rows : [];
    const cik = rows.map(({ filing }) => /\/data\/(\d+)\//.exec(filing ?? "")?.[1]).find(Boolean), { quarters } = JSON.parse(String(row.data)) as Company;
    if (cik && quarters.length) yield { symbol, cik: Number(cik), ends: quarters.map((q) => q.end), full: rows[0]!.adjusted.now !== null && rows[0]!.adjusted.before !== null };
  }
}

async function main(file: string, folder: string) {
  if (!SEC_CONTACT) throw new Error("no contact");
  mkdirSync(folder, { recursive: true });
  const until = Date.now() + Number(process.env.MINUTES || 150) * 60_000, only = new Set((process.env.COMPANIES ?? "").split(/\s+/).filter(Boolean));
  const all = [...companies(file, process.env.DATA_DIR!)].flatMap((one) => (only.size ? (only.has(one.symbol) ? [{ ...one, named: true }] : []) : [one])), queue = [...all];
  const unknown = [...only].filter((s) => !all.some((one) => one.symbol === s));
  if (unknown.length) console.log(`Named, but without a release on record: ${unknown.join(" ")}`);
  // The others are in the middle of a company then, and stop there too.
  const unlessRefused = <A, T>(ask: (of: A) => Promise<T>) => async (of: A): Promise<T> => {
    if (refused) throw new Error("refused");
    return ask(of).catch((error: unknown) => { refused ||= isRefusal(error); throw error; });
  };
  const source = {
    filings: unlessRefused((cik: number) => announcements(cik, Date.now(), REACH)), text: unlessRefused(fetchText),
    // On the shares of each time, as the releases are.
    figures: unlessRefused((symbol: string) => companyFinancials(symbol, [], fetchFacts)),
  };
  const failed: string[] = [];
  let done = 0, whole = 0, none = 0, inARow = 0, refused = false;
  const work = async () => {
    while (Date.now() < until && !refused && inARow < TOO_MANY) {
      const one = queue.shift();
      if (!one) return;
      const listed = await gather(one, folder, source).catch((error: unknown) => { failed.push(one.symbol); inARow = error instanceof HttpError && error.status === 404 ? 0 : inARow + 1; return undefined; });
      if (listed === undefined) continue;
      inARow = 0;
      if (listed) appendFileSync(join(folder, "companies.jsonl"), `${JSON.stringify(listed)}\n`);
      if (!listed) none++; else if (listed.whole) whole++;
      if (++done % 250 === 0) console.log(`${done} of ${all.length} companies, ${whole} of them whole, ${failed.length} failed`);
    }
  };
  await Promise.all(Array.from({ length: WORKERS }, work));
  console.log(`${done} of ${all.length} companies: ${whole} with all their releases, ${none} without one; ${failed.length} failed, ${queue.length} not asked for`);
  if (refused) console.log("SEC refused, so it was asked no more.");
  if (failed.length) console.log(`Failed, so in none of the tables: ${failed.join(" ")}`);
  // What there is can still be compared, but the run shows that it isn't all.
  if (refused || queue.length || failed.length > all.length / 20) process.exitCode = 1;
}

if (import.meta.main) {
  const [file, folder] = process.argv.slice(2);
  await main(file ?? "", folder ?? "").catch(() => {
    // An error of Node's own can hold what was asked for.
    console.log("It stopped on an error of its own.");
    process.exitCode = 1;
  });
}
