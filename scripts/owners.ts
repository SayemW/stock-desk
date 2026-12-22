/// <reference lib="dom.asynciterable" />
// Optional, on-demand import. Raw positions stay out of the app database.
import { createWriteStream } from "node:fs";
import { mkdtemp, rm } from "node:fs/promises";
import { join } from "node:path";
import { pipeline } from "node:stream/promises";
import { DATA_DIR } from "../src/server/config.ts";
import { owners, storeCounts } from "../src/server/owners.ts";
import { archives, ownerCounts, tables } from "./owner-counts.ts";

const mirror = "trader298/sec-nport";

async function get(url: string) {
  const response = await fetch(url, { signal: AbortSignal.timeout(600_000) });
  if (!response.ok || !response.body) throw new Error(`N-PORT mirror returned ${response.status} for ${url}`);
  return response;
}

async function run() {
  const count = Number(process.argv[2] ?? 4);
  if (!Number.isInteger(count) || count < 1 || count > 12) throw new Error("Choose from 1 to 12 quarters.");
  const { DuckDBConnection } = await import("@duckdb/node-api").catch(() => {
    throw new Error("The Owners importer needs DuckDB. Run npm install --include=optional on a supported platform.");
  });
  const response = await get("https://huggingface.co/api/datasets/" + mirror);
  const { sha, siblings } = await response.json() as { sha: string; siblings: { rfilename: string }[] };
  const quarters = archives(siblings.map(s => s.rfilename)).slice(0, count);
  if (!quarters.length) throw new Error("No complete N-PORT archives found.");
  const done = new Set(owners("").map(r => r.day));
  for (const { day, path } of quarters) {
    if (done.has(day)) {
      console.log(day, "already imported");
      continue;
    }
    const directory = await mkdtemp(join(DATA_DIR, "nport-"));
    const conn = await DuckDBConnection.create();
    try {
      await conn.run("SET threads=2; SET memory_limit='768MB'");
      for (const table of tables) {
        console.log(day, "downloading", table);
        const file = join(directory, table + ".parquet");
        const data = await get(`https://huggingface.co/datasets/${mirror}/resolve/${sha}/${table}/${path}`);
        await pipeline(data.body!, createWriteStream(file));
        await conn.run(`CREATE VIEW ${table} AS FROM read_parquet('${file.replaceAll("'", "''")}')`);
      }
      const result = await conn.runAndReadAll(ownerCounts, [day]);
      const rows = result.getRowObjectsJson() as { symbol: string; funds: number; coverage: number }[];
      storeCounts(day, rows[0]?.coverage ?? 0, rows);
      console.log(day, rows.length, "stocks,", rows[0].coverage, "reporting fund series");
    } finally {
      conn.closeSync();
      await rm(directory, { recursive: true });
    }
  }
}

run().catch(error => {
  console.error("Owners:", error.message);
  process.exitCode = 1;
});
