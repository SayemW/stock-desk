// A trial: reads the adjusted earnings per share of some companies from their results releases.
//   DATA_DIR=<empty folder> SEC_CONTACT=<address> node scripts/releases-trial.ts SYMBOLS.txt releases.csv
// SEC lets only those read the releases who say whom to contact. The log is public, so it gives counts and
// never an error's own text.
import { readFileSync, writeFileSync } from "node:fs";
import { HttpError } from "../src/server/fetch.ts";
import { resultsReleases, type ReleaseRow } from "../src/server/releases.ts";
import { COLUMNS, perShare } from "./releases-check.ts";

/** `how` in the characters the table allows. */
const plain = (text: string) => text.normalize("NFKD").replace(/[^\w ()/:+-]+/g, " ").replace(/\s+/g, " ").trim().slice(0, 80).trim() || "no label";

export function csvLine({ symbol, quarter, adjusted, official, filing, how }: ReleaseRow): string {
  const figures = [adjusted.now, adjusted.before, official.now, official.before].map(perShare);
  return [symbol, quarter ?? "", ...figures, filing ?? "", plain(how)].join(",");
}

const WORKERS = 4;

const NONE = { now: null, before: null };
const failedRow = (symbol: string, how: string): ReleaseRow[] => [{ symbol, quarter: null, adjusted: NONE, official: NONE, filing: null, how }];

/** What `read` gives for each company, in their order; `failedOne` stands in where it couldn't be read. */
export async function readEach<T>(symbols: readonly string[], read: (symbol: string) => Promise<T>, failedOne: (symbol: string, how: string) => T): Promise<T[]> {
  const queue = [...symbols], found = new Map<string, T>();
  let failed = 0;
  const work = async () => {
    for (let symbol = queue.shift(); symbol; symbol = queue.shift()) {
      try {
        found.set(symbol, await read(symbol));
      } catch (error) {
        failed++;
        const how = error instanceof HttpError ? `failed: answer ${error.status}` : "failed";
        found.set(symbol, failedOne(symbol, how));
      }
      if (found.size % 25 === 0) console.log(`${found.size} of ${symbols.length} companies, ${failed} failed`);
    }
  };
  await Promise.all(Array.from({ length: WORKERS }, work));
  console.log(`${found.size} companies read, ${failed} failed`);
  return symbols.map((s) => found.get(s)!);
}

/** The companies in the file named first, and the file for the table. */
export function given() {
  const [list, out] = process.argv.slice(2);
  if (!list || !out) throw new Error("Which file has the symbols, and where should the table go?");
  return { symbols: [...new Set(readFileSync(list, "utf8").split(/\s+/).filter(Boolean))], out };
}

if (import.meta.main) {
  const { symbols, out } = given();
  const rows = (await readEach(symbols, resultsReleases, failedRow)).flat();
  writeFileSync(out, [COLUMNS.map(([name]) => name).join(","), ...rows.map(csvLine)].join("\n") + "\n");
}
