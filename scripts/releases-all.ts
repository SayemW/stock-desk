// Reads the adjusted earnings of all companies from their results releases, in as many runs as it takes:
//   DATA_DIR=... SEC_CONTACT=<address> [COMPANIES="A B"] [MINUTES=300] node scripts/releases-all.ts OUT_DIR
// What DATA_DIR holds from the runs before isn't read again. The two tables are written after every run,
// with all that is there by then. The log is public: it gives counts, and never an error's own text.
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { db } from "../src/server/db.ts";
import { SEC_CONTACT } from "../src/server/config.ts";
import { tickerList } from "../src/server/sec.ts";
import { bringUpToDate, growthRows, outcomes, quarterRows } from "../src/server/adjusted.ts";
import { allSymbols } from "../src/server/symbols.ts";
import { carryOn, counts, stopAt, toRead, type Outcome } from "./releases-carry-on.ts";
import { COLUMNS, GROWTH_COLUMNS, tooLarge } from "./releases-check.ts";
import { growthLine } from "./releases-growth.ts";
import { csvLine } from "./releases-trial.ts";

// Whatever goes wrong outside the reading of one company: its text might hold what the log mustn't.
for (const kind of ["uncaughtException", "unhandledRejection"] as const) {
  process.on(kind, () => {
    console.log("It stopped on an error of its own. What was read is kept.");
    process.exit(1);
  });
}

const out = process.argv[2];
if (!out) throw new Error("Say where to write the tables");

// Which failed, so that the next run tries them after those it hasn't read at all.
db.exec("CREATE TABLE IF NOT EXISTS adjusted_failed (symbol TEXT PRIMARY KEY)");
const failedOnes = () => db.prepare("SELECT symbol FROM adjusted_failed").all().map((row) => String(row.symbol));
/** One that was read after it had failed counts as read. */
const standing = () => new Map<string, Outcome>([...failedOnes().map((s) => [s, "failed"] as const), ...outcomes()]);

function writeTables(folder: string) {
  const table = (name: string, columns: typeof COLUMNS, lines: string[]) =>
    writeFileSync(join(folder, name), [columns.map(([c]) => c).join(","), ...lines].join("\n") + "\n");
  mkdirSync(folder, { recursive: true });
  table("releases.csv", COLUMNS, quarterRows().map(csvLine));
  table("growth.csv", GROWTH_COLUMNS, growthRows().map(({ symbol, growth }) => growthLine(symbol, growth)));
}

// Asked anew, so that it lasts for the whole run. Without it most companies would seem unknown to SEC,
// count as read, and never be tried again.
db.prepare("DELETE FROM cache WHERE key = 'sec:tickers'").run();
if (SEC_CONTACT && !(await tickerList())) {
  db.prepare("DELETE FROM cache WHERE key = 'sec:tickers'").run();
  console.log("SEC's list of companies can't be had just now, so nothing was read.");
  process.exit(1);
}

const only = (process.env.COMPANIES ?? "").split(/\s+/).filter(Boolean);
const symbols = only.length ? only : (await allSymbols()).map((s) => s.symbol);
const start = Date.now(), minutes = Number(process.env.MINUTES || 300);
const wanted = toRead(symbols, standing());
console.log(`${symbols.length} companies, ${wanted.length} of them to be read.`);
const end = await carryOn({
  symbols: wanted, read: bringUpToDate, until: Math.min(stopAt(start), start + minutes * 60_000),
  failed: (symbol) => { db.prepare("INSERT OR IGNORE INTO adjusted_failed VALUES (?)").run(symbol); },
});
console.log(`Ended as ${end}, after ${Math.round((Date.now() - start) / 60_000)} minutes.`);
console.log(counts(symbols, standing()));
const rows = quarterRows();
console.log(`Of those without a release, not found at SEC: ${rows.filter((r) => r.how === "not found at SEC").length}`);
console.log(`Figures of a million a share or more, left out of the table: ${rows.flatMap((r) => [r.adjusted, r.official]).flatMap((p) => [p.now, p.before]).filter(tooLarge).length}`);
writeTables(out);
// So that the run shows red; what was read is kept all the same.
if (end === "too many failures") process.exitCode = 1;
