// A trial: reads the quarters of the companies abroad that file none with SEC from the releases they attach to
// their 6-K. The app doesn't use it yet.
//   DATA_DIR=<empty folder> SEC_CONTACT=<address> node scripts/abroad.ts COMPANIES.sqlite QUARTERS.csv PAIRS.jsonl
// The log is public: it gives counts, and never an error's own text.
import { writeFileSync } from "node:fs";
import { DatabaseSync } from "node:sqlite";
import { readEach } from "./releases-trial.ts";
import { foundIn, isByHalves, isEmpty, releasesOf, sixKs, type FiledPage, type Found, type Read, type YearKnown } from "../src/server/abroad.ts";
import { fetchText } from "../src/server/releases.ts";
import { filingState } from "../src/server/sec.ts";
import { daysBetween } from "../src/shared/periods.ts";
import { profitOf } from "../src/shared/release-quarter.ts";
import type { Company } from "../src/shared/types.ts";

/** Whose last year is older has stopped filing, or something else is wrong. */
const RECENT = 550;
/** Whose last quarter at SEC ended longer ago files none there any more. */
const STOPPED = 260;
/** Each proves the quarters of the year after it. */
const YEARS = 2;
const WHAT = ["sales", "profit", "eps"] as const;

export interface Known { currency: string; years: YearKnown[] }

/** The companies with a recent year and no quarters, or none for long, with their last years, newest first. */
export function abroad(companies: Iterable<{ symbol: string; data: string }>, today: string): Map<string, Known> {
  return new Map([...companies].flatMap(({ symbol, data }) => {
    const { quarters, years, currency = "USD" } = JSON.parse(data) as Company, last = years.filter((y) => y.sales !== null || y.eps !== null).slice(-YEARS).reverse();
    if ((quarters.length && daysBetween(quarters.at(-1)!.end, today) <= STOPPED) || !last[0] || daysBetween(last[0].end, today) > RECENT) return [];
    return [[symbol, { currency, years: last.map((y) => ({ end: y.end, sales: y.sales, profit: profitOf(y), eps: y.eps })) }] as const];
  }));
}

export interface Row { symbol: string; currency: string; /** By the end of the year that proves them, newest first. */ found: [yearEnd: string, found: Found][]; releases: Read[]; /** Why nothing could be read. */ how: string }

export const HEAD = "symbol,currency,quarter,figure,now,year_before,by,filing";
/** A line for each quarter's figure, and one that says why where a year has none. Symbols, days, figures and SEC's addresses only. */
export const linesOf = ({ symbol, currency, found, releases, how }: Row): string[] => (found.length ? found.flatMap(([yearEnd, of]) => WHAT.flatMap((what) => {
  const one = of[what];
  if (typeof one === "string") return [[symbol, currency, "", what, "", "", `${one} for ${yearEnd}`, ""].join(",")];
  return one.quarters.map((q) => [symbol, currency, q.end, what, q.now, q.before, one.by, releases.find((r) => r.end === q.end)?.filing ?? ""].join(","));
})) : [[symbol, currency, "", "", "", "", how, ""].join(",")]);

/** How many companies came how far by their newest year, and how many quarters there are, for the log. */
export function summary(rows: readonly Row[]): string {
  return WHAT.map((what) => {
    const ways = rows.map(({ found, how }) => { const one = found[0]?.[1][what] ?? how; return typeof one === "string" ? one : one.quarters.length ? `proven by the ${one.by}` : "proven, but no quarter since"; });
    const quarters = rows.map(({ found }) => found.reduce((sum, [, of]) => { const one = of[what]; return sum + (typeof one === "string" ? 0 : one.quarters.length); }, 0));
    return `${what}: ${[...Map.groupBy(ways, (w) => w)].map(([way, of]) => `${way} ${of.length}`).sort().join(", ")}; quarters ${quarters.reduce((a, b) => a + b, 0)}, companies with six or more ${quarters.filter((n) => n >= 6).length}`;
  }).join("\n");
}

export const foundOver = (releases: readonly Read[], years: readonly YearKnown[]) => years.map((year): Row["found"][number] => [year.end, foundIn(releases, year)]);

async function read(symbol: string, { currency, years }: Known, today: string): Promise<Row> {
  const cik = (await filingState(symbol))?.cik;
  if (!cik) return { symbol, currency, found: [], releases: [], how: "not found at SEC" };
  const { filings } = JSON.parse(await fetchText(`https://data.sec.gov/submissions/CIK${String(cik).padStart(10, "0")}.json`)) as { filings: { recent: FiledPage } };
  const releases = await releasesOf({ cik, years }, sixKs(filings.recent), fetchText, today);
  const isRead = releases.some((r) => !isEmpty(r));
  return { symbol, currency, found: isRead ? foundOver(releases, years) : [], releases, how: isRead ? "" : isByHalves(releases) ? "reports by half-years" : "no figures of a quarter" };
}

async function main(file: string, out: string, pairs: string) {
  const today = new Date().toISOString().slice(0, 10);
  const stored = new DatabaseSync(file, { readOnly: true }).prepare("SELECT symbol, data FROM companies WHERE data IS NOT NULL ORDER BY symbol").iterate() as unknown as Iterable<{ symbol: string; data: string }>;
  const all = abroad(stored, today), rows = await readEach([...all.keys()], (symbol) => read(symbol, all.get(symbol)!, today), (symbol, how): Row => ({ symbol, currency: all.get(symbol)!.currency, found: [], releases: [], how }));
  console.log(`${all.size} companies abroad without quarters of late\n${summary(rows)}`);
  writeFileSync(out, [HEAD, ...rows.flatMap(linesOf)].join("\n") + "\n");
  // With these the rules can be tried again without asking SEC.
  writeFileSync(pairs, rows.map(({ symbol, releases }) => JSON.stringify({ symbol, ...all.get(symbol), releases })).join("\n") + "\n");
}

if (import.meta.main) {
  const [file, out, pairs] = process.argv.slice(2);
  if (!file || !out || !pairs) throw new Error("Say where the companies are, and where to write the quarters and what they were found from");
  await main(file, out, pairs).catch(() => {
    // An error of Node's own can hold what was asked for.
    console.log("It stopped on an error of its own.");
    process.exitCode = 1;
  });
}
