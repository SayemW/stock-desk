// The income statements that companies filed, line by line, from SEC's Financial Statement Data Sets: the measure for
// which labels stand for sales. A trial by hand; the app and the builds don't use it.
//   SEC_CONTACT=<address> node scripts/statement-lines.ts get DIR [QUARTERS]     downloads; needs no package
//   node scripts/statement-lines.ts read DIR                                     needs DuckDB, and no address
// The log is public: it gives days and counts, and never an error's own text.
import { execFileSync } from "node:child_process";
import { createWriteStream, mkdirSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { Readable } from "node:stream";
import { pipeline } from "node:stream/promises";
import { askSec, tickerList } from "../src/server/sec.ts";

const PAGE = "https://www.sec.gov/data-research/sec-markets-data/financial-statement-data-sets";
/** What each archive has that is used: the reports, their values, and the order of the lines in their statements. */
const TABLES = ["sub", "num", "pre"] as const;
/** A year of reports, so that nearly every company has its yearly one among them. */
const QUARTERS = 4;

/** The archives on SEC's page, the newest first, each with the reports filed in one quarter. */
export const archives = (page: string): { quarter: string; path: string }[] =>
  [...page.matchAll(/href="(\/files\/[\w/-]+\/(20\d\dq[1-4])\.zip)"/g)].map(([, path, quarter]) => ({ quarter: quarter!, path: path! }))
    .sort((a, b) => b.quarter.localeCompare(a.quarter));

async function get(dir: string, most: number): Promise<void> {
  mkdirSync(dir, { recursive: true });
  const listed = archives(await (await askSec(PAGE)).text()).slice(0, most);
  if (!listed.length) throw new Error("SEC's page lists no archives");
  const tickers = (await tickerList()) ?? {};
  console.log(Object.keys(tickers).length, "tickers");
  writeFileSync(join(dir, "tickers.json"), JSON.stringify(tickers));
  for (const { quarter, path } of listed) {
    const answer = await askSec(new URL(path, PAGE).href, 10 * 60_000);
    await pipeline(Readable.from(answer.body as unknown as AsyncIterable<Uint8Array>), createWriteStream(join(dir, `${quarter}.zip`)));
    console.log(quarter, "downloaded");
  }
}

const quoted = (path: string) => `'${path.replaceAll("'", "''")}'`;

/** Yearly and quarterly reports, and what companies abroad file. Where a later one takes the place of a report, only that. */
const FORMS = String.raw`regexp_matches(form, '^(10-K|10-KT|10-Q|10-QT|20-F|40-F|6-K)(/A)?$') AND prevrpt = '0'`;
/** The days that a report's own figures are for, in quarters: a year, or for a quarter's report that quarter. Abroad, whatever it gives. */
const LENGTH = String.raw`CASE WHEN form LIKE '10-Q%' THEN qtrs = '1' WHEN form LIKE '6-K%' THEN qtrs IN ('1', '2', '3') ELSE qtrs = '4' END`;

/** What can stand for what comes in, also where a report has it only in its notes: a list of labels meets those in SEC's collected data too. */
const COMES_IN = "Revenue|Sales|InterestIncome|InvestmentIncome|NoninterestIncome|LeaseIncome|PremiumsEarned";

/**
 * Three files: each line of each income statement in its order, with its label and the value for the report's own period;
 * what a whole report gives under the labels that can stand for sales; and earnings per share by class of shares, which
 * SEC's collected data leaves out.
 */
export async function read(dir: string): Promise<Record<"reports" | "lines" | "sales" | "classes", number>> {
  const { DuckDBConnection } = await import("@duckdb/node-api"), conn = await DuckDBConnection.create();
  const quarters = readdirSync(dir).flatMap((name) => /^(20\d\dq[1-4])\.zip$/.exec(name)?.[1] ?? []).sort();
  if (!quarters.length) throw new Error("No archive to read");
  try {
    await conn.run(`SET memory_limit='4GB'; SET temp_directory=${quoted(join(dir, "spill"))}`);
    for (const quarter of quarters) execFileSync("unzip", ["-q", "-o", join(dir, `${quarter}.zip`), ...TABLES.map((t) => `${t}.txt`), "-d", join(dir, quarter)]);
    for (const table of TABLES) {
      const files = quarters.map((quarter) => quoted(join(dir, quarter, `${table}.txt`))).join(", ");
      // A field with a tab or a quote in it stands in quotes, and its own quotes are doubled.
      await conn.run(`CREATE VIEW ${table} AS FROM read_csv([${files}], delim='\t', header=true, all_varchar=true, quote='"', escape='"', union_by_name=true)`);
    }
    await conn.run(`CREATE TABLE reports AS SELECT adsh, cik, name, sic, countryba, form, period, fy, fp, filed FROM sub WHERE ${FORMS}`);
    // Of the whole company: no part of it, and no company within it.
    await conn.run(`CREATE TABLE figures AS SELECT num.*, form FROM num JOIN reports USING (adsh) WHERE ddate = period AND coalesce(coreg, '') = '' AND ${LENGTH}`);
    await conn.run(`COPY (SELECT r.adsh, r.cik, r.name, r.sic, r.countryba, r.form, r.period, r.fy, r.fp, r.filed, p.report::INT AS report, p.line::INT AS line, p.stmt, p.tag, p.version, p.plabel, p.negating,
        f.qtrs, f.uom, f.value::DOUBLE AS value
      FROM pre p JOIN reports r USING (adsh) LEFT JOIN figures f ON f.adsh = p.adsh AND f.tag = p.tag AND f.version = p.version AND coalesce(f.segments, '') = ''
      WHERE p.stmt IN ('IS', 'CI') AND p.inpth = '0' ORDER BY r.cik, r.adsh, p.report::INT, p.line::INT) TO ${quoted(join(dir, "lines.parquet"))} (FORMAT parquet, COMPRESSION zstd)`);
    await conn.run(`COPY (SELECT adsh, cik, tag, version, qtrs, uom, value::DOUBLE AS value FROM figures JOIN reports USING (adsh)
      WHERE coalesce(segments, '') = '' AND regexp_matches(tag, '${COMES_IN}') ORDER BY cik, adsh, tag) TO ${quoted(join(dir, "sales.parquet"))} (FORMAT parquet, COMPRESSION zstd)`);
    await conn.run(`COPY (SELECT adsh, cik, name, f.form, period, tag, segments, qtrs, uom, value::DOUBLE AS value FROM figures f JOIN reports USING (adsh)
      WHERE tag LIKE 'EarningsPerShare%' AND segments LIKE '%ClassOfStock=%' ORDER BY cik, adsh, tag) TO ${quoted(join(dir, "classes.parquet"))} (FORMAT parquet, COMPRESSION zstd)`);
    const count = async (from: string) => Number((await conn.runAndReadAll(`SELECT count(*) FROM ${from}`)).getRows()[0]![0]), file = (name: string) => count(`read_parquet(${quoted(join(dir, `${name}.parquet`))})`);
    return { reports: await count("reports"), lines: await file("lines"), sales: await file("sales"), classes: await file("classes") };
  } finally {
    conn.closeSync();
    for (const quarter of quarters) rmSync(join(dir, quarter), { recursive: true, force: true });
  }
}

if (import.meta.main) {
  const [step, dir, most = String(QUARTERS)] = process.argv.slice(2);
  try {
    if (step === "get" && dir && /^[1-8]$/.test(most)) await get(dir, Number(most));
    else if (step === "read" && dir) console.log(await read(dir));
    else throw new Error("Say which step, and where the files are");
  } catch (error) {
    // Whatever it says could hold the address.
    console.log(step === "get" ? "The download failed." : error);
    process.exitCode = 1;
  }
}
