// Counts which funds hold which stock, from SEC's files of Form N-PORT:
//   node scripts/owners.ts DIR [NEW]
// DIR has the positions of quarters counted before (positions-DAY.parquet). At most NEW more are
// downloaded, 1 if left out, about 460 MB each. Then writes the file for the app and its manifest.
/// <reference lib="dom.asynciterable" />
import { execFileSync } from "node:child_process";
import { createWriteStream, existsSync, mkdirSync, mkdtempSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { Readable } from "node:stream";
import { pipeline } from "node:stream/promises";
import { DuckDBConnection } from "@duckdb/node-api";
import { jsonFile } from "./daily-files.ts";
import { archives, checkQuarters, HOLDERS, NUMBERS, ownerFile, POSITIONS, REPORTING, REPORTS, TABLES, type HolderRow, type NumberRow } from "./owner-counts.ts";
import { askSec } from "../src/server/sec.ts";
import { QUARTERS, type OwnerFile } from "../src/shared/owners.ts";

const PAGE = "https://www.sec.gov/data-research/sec-markets-data/form-n-port-data-sets";
const quoted = (path: string) => `'${path.replaceAll("'", "''")}'`;

async function connect(folder: string) {
  const conn = await DuckDBConnection.create();
  await conn.run(`SET memory_limit='4GB'; SET temp_directory=${quoted(join(folder, "spill"))}`);
  return conn;
}

/** One quarter's positions, from the archive at `path` on SEC's site. */
export async function count(day: string, zip: string, folder: string, out: string) {
  execFileSync("unzip", ["-q", "-o", zip, ...TABLES.map((t) => `${t}.tsv`), "-d", folder]);
  rmSync(zip);
  const conn = await connect(folder);
  try {
    for (const table of TABLES) {
      // Every line as it is: a quote in a name is only a quote.
      await conn.run(`CREATE VIEW ${table} AS FROM read_csv(${quoted(join(folder, `${table}.tsv`))}, delim='\t', header=true, all_varchar=true, quote='', escape='')`);
    }
    await conn.run(REPORTS, [day]);
    await conn.run(POSITIONS);
    await conn.run(`COPY positions TO ${quoted(out)} (FORMAT parquet, COMPRESSION zstd)`);
  } finally {
    conn.closeSync();
  }
}

async function addQuarter(dir: string, { day, path }: { day: string; path: string }) {
  const folder = mkdtempSync(join(dir, "nport-"));
  try {
    console.log(day, "downloading");
    const zip = join(folder, "archive.zip"), answer = await askSec(new URL(path, PAGE).href, 40 * 60_000);
    await pipeline(Readable.from(answer.body!), createWriteStream(zip));
    console.log(day, "counting");
    await count(day, zip, folder, join(dir, `positions-${day}.parquet`));
  } finally {
    rmSync(folder, { recursive: true });
  }
}

const counted = (dir: string) => readdirSync(dir).flatMap((name) => /^positions-(\d{4}-\d\d-\d\d)\.parquet$/.exec(name)?.[1] ?? []).sort().reverse();

/** All quarters in `dir` together. */
export async function together(dir: string): Promise<OwnerFile> {
  const conn = await connect(dir);
  try {
    const all = counted(dir).slice(0, QUARTERS).map((day) => `SELECT *, DATE '${day}' AS day FROM read_parquet(${quoted(join(dir, `positions-${day}.parquet`))})`);
    await conn.run(`CREATE TABLE held AS ${all.join(" UNION ALL ")}`);
    const rows = async <T>(sql: string) => (await conn.runAndReadAll(sql)).getRowObjectsJson() as T[];
    return ownerFile(await rows<OwnerFile["quarters"][number]>(REPORTING), await rows<NumberRow>(NUMBERS), await rows<HolderRow>(HOLDERS));
  } finally {
    conn.closeSync();
  }
}

async function run(dir: string, most: number) {
  mkdirSync(dir, { recursive: true });
  const listed = archives(await (await askSec(PAGE)).text());
  if (!listed.length) throw new Error("SEC's page lists no files");
  const missing = listed.filter(({ day }) => !existsSync(join(dir, `positions-${day}.parquet`))).slice(0, most);
  for (const quarter of missing) await addQuarter(dir, quarter);
  const file = await together(dir);
  for (const { day, funds } of file.quarters) console.log(day, funds, "funds");
  const stocks = Object.keys(file.stocks).length;
  console.log(stocks, "stocks");
  checkQuarters(file.quarters, stocks);
  // Named after the day and the quarters in it, so that a new one never takes an old one's name.
  const packed = await jsonFile(`owners-${file.quarters[0]!.day}-${file.quarters.length}-${Date.now()}`, file, dir);
  writeFileSync(join(dir, "manifest.json"), JSON.stringify(packed));
}

if (import.meta.main) {
  const [dir, most = "1"] = process.argv.slice(2);
  if (!dir || !/^\d$/.test(most)) throw new Error("Give a folder, and how many new quarters to count");
  await run(dir, Number(most));
}
