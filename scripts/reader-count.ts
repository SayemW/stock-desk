// What this checkout's reader finds in the releases that `reader-pages.ts` has fetched. Run once for each reader over
// the same pages; what differs between their tables is then only the readers' doing. It asks nobody for anything:
//   DATA_DIR=<empty folder> node scripts/reader-count.ts COMPANIES.sqlite PAGES OUT_DIR
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { pageIn, type Listed } from "./reader-pages.ts";
import { COLUMNS, GROWTH_COLUMNS } from "./releases-check.ts";
import { growthLine } from "./releases-growth.ts";
import { csvLine } from "./releases-trial.ts";
import { readAdjusted, type Source } from "../src/server/adjusted.ts";
import { quarterOf, readQuarter, type ReleaseRow } from "../src/server/releases.ts";
import type { Growth } from "../src/server/release-growth.ts";
import type { Company } from "../src/shared/types.ts";

const YEAR_ROW = "full year: ";

/** The rows of one company: all that a rating needs where all is there, or else its newest quarter's. A full year's `how` says so. */
export async function rowsFor({ symbol, cik, filings, whole, figures }: Listed, published: Pick<Company, "quarters" | "years">, text: Source["text"], today: string): Promise<{ rows: ReleaseRow[]; growth: Growth | null }> {
  const { quarters, years } = figures ?? published;
  if (!whole) {
    const end = quarterOf(filings[0]!.filed, quarters.map((q) => q.end))!;
    return { rows: [await readQuarter({ symbol, cik, quarters, years, splits: [], text }, end, filings)], growth: null };
  }
  const source: Source = { state: async () => null, splits: async () => [], filings: async () => filings, figures: async () => ({ quarters, years }), text };
  const { kept } = await readAdjusted(symbol, cik, null, source, today);
  return { rows: [...kept.rows, ...(kept.older ?? []), ...(kept.years ?? []).map((r) => ({ ...r, how: YEAR_ROW + r.how }))], growth: kept.growth };
}

async function main(file: string, folder: string, out: string) {
  const find = new DatabaseSync(file, { readOnly: true }).prepare("SELECT data FROM companies WHERE symbol = ?");
  const table: string[] = [], growths: string[] = [], today = new Date().toISOString().slice(0, 10);
  const failed: string[] = [];
  let read = 0;
  for (const line of readFileSync(join(folder, "companies.jsonl"), "utf8").trimEnd().split("\n")) {
    const one = JSON.parse(line) as Listed;
    try {
      const { rows, growth } = await rowsFor(one, JSON.parse(String(find.get(one.symbol)!.data)) as Company, pageIn(folder), today);
      table.push(...rows.map(csvLine));
      if (growth) growths.push(growthLine(one.symbol, growth));
      if (rows.some((r) => r.adjusted.now !== null)) read++;
    } catch {
      // Also where it asks for a page that wasn't fetched: without all of them it isn't compared.
      failed.push(one.symbol);
    }
  }
  mkdirSync(out, { recursive: true });
  for (const [name, columns, lines] of [["releases.csv", COLUMNS, table], ["growth.csv", GROWTH_COLUMNS, growths]] as const) writeFileSync(join(out, name), `${[columns.map(([c]) => c).join(","), ...lines].join("\n")}\n`);
  console.log(`${read} companies with an adjusted figure, ${growths.length} read whole, ${failed.length} not read, for want of a page or by an error${failed.length ? `: ${failed.join(" ")}` : ""}`);
}

if (import.meta.main) {
  const [file, folder, out] = process.argv.slice(2);
  if (!file || !folder || !out) throw new Error("Say where the companies and the pages are, and where to write the tables");
  await main(file, folder, out);
}
