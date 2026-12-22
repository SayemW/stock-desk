// A trial: reads the adjusted earnings per share of some companies from their results releases.
//   DATA_DIR=<empty folder> SEC_CONTACT=<address> node scripts/releases-trial.ts SYMBOLS.txt releases.csv
// SEC lets only those read the releases who say whom to contact. The log is public, so it gives counts and
// never an error's own text.
import { readFileSync, writeFileSync } from "node:fs";
import { HttpError } from "../src/server/fetch.ts";
import { resultsReleases, type ReleaseRow } from "../src/server/releases.ts";
import { COLUMNS } from "./releases-check.ts";

/** `how` in the characters the table allows. */
const plain = (text: string) => text.normalize("NFKD").replace(/[^\w ()/:+-]+/g, " ").replace(/\s+/g, " ").trim().slice(0, 80).trim() || "no label";

export function csvLine({ symbol, quarter, adjusted, official, filing, how }: ReleaseRow): string {
  return [symbol, quarter, adjusted.now, adjusted.before, official.now, official.before, filing, plain(how)].map((x) => x ?? "").join(",");
}

const WORKERS = 4;

async function readAll(symbols: readonly string[]): Promise<ReleaseRow[]> {
  const queue = [...symbols], found = new Map<string, ReleaseRow[]>();
  const none = { now: null, before: null };
  let failed = 0;
  const work = async () => {
    for (let symbol = queue.shift(); symbol; symbol = queue.shift()) {
      try {
        found.set(symbol, await resultsReleases(symbol));
      } catch (error) {
        failed++;
        const how = error instanceof HttpError ? `failed: answer ${error.status}` : "failed";
        found.set(symbol, [{ symbol, quarter: null, adjusted: none, official: none, filing: null, how }]);
      }
      if (found.size % 25 === 0) console.log(`${found.size} of ${symbols.length} companies, ${failed} failed`);
    }
  };
  await Promise.all(Array.from({ length: WORKERS }, work));
  console.log(`${found.size} companies read, ${failed} failed`);
  return symbols.flatMap((s) => found.get(s)!);
}

if (import.meta.main) {
  const [list, out] = process.argv.slice(2);
  if (!list || !out) throw new Error("Which file has the symbols, and where should the table go?");
  const symbols = [...new Set(readFileSync(list, "utf8").split(/\s+/).filter(Boolean))];
  const rows = await readAll(symbols);
  writeFileSync(out, [COLUMNS.map(([name]) => name).join(","), ...rows.map(csvLine)].join("\n") + "\n");
}
