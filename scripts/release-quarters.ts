// For how many companies the figures in a results release are those of the later filing, from the tables that
// scripts/releases-all.ts has kept in DATA_DIR. It asks nobody:
//   DATA_DIR=... node scripts/release-quarters.ts COMPANIES.sqlite OUT.csv
import { writeFileSync } from "node:fs";
import { DatabaseSync } from "node:sqlite";
import { behind, behindLines, behindSummary, newestQuarters } from "./adjusted-behind.ts";
import { growthSummary } from "./adjusted-growth.ts";
import { againLines, againSummary, compared, givenAgain, linesOf, summary, type Again, type Compared } from "./release-quarters-share.ts";
import { allAdjusted, quarterRows, withoutGrowth, type Kept } from "../src/server/adjusted.ts";
import { db } from "../src/server/db.ts";
import { statementsIn } from "../src/server/release-statements.ts";
import type { Company } from "../src/shared/types.ts";

const [companies, out] = process.argv.slice(2);
if (!companies || !out) throw new Error("Say where the companies are, and where to write the table");
const stored = new DatabaseSync(companies, { readOnly: true }), find = stored.prepare("SELECT data FROM companies WHERE symbol = ? AND data IS NOT NULL");

const all: Compared[] = [], again: Again[] = [], others: string[] = [];
let without = 0;
for (const row of db.prepare("SELECT symbol, data FROM adjusted ORDER BY symbol").iterate()) {
  const symbol = String(row.symbol), company = find.get(symbol);
  if (!company) continue;
  const { said } = JSON.parse(String(row.data)) as Kept, { quarters } = JSON.parse(String(company.data)) as Company;
  const twice = givenAgain(Object.entries(said).flatMap(([key, one]) => (key.endsWith(" 3") ? [one] : [])));
  again.push(...twice);
  others.push(...againLines(symbol, twice));
  for (const [key, { end, filing, official }] of Object.entries(said)) {
    const tables = key.endsWith(" 3") && filing ? statementsIn(filing.slice(0, filing.lastIndexOf("/"))) : [];
    if (key.endsWith(" 3") && filing && !tables.length) without++;
    if (tables.length) all.push({ symbol, ...compared(tables, { end, official }, quarters) });
  }
}
// Also those filed before last year, whose tables aren't kept, and some that have none.
console.log(`Quarters with a release of which no tables are kept: ${without}`);
console.log(summary(all));
console.log(againSummary(again));
const shown = allAdjusted(), late = behind(newestQuarters(stored), shown, quarterRows());
console.log(behindSummary(late, shown.size));
console.log(growthSummary(withoutGrowth()));
writeFileSync(out, [...linesOf(all), ...others, ...behindLines(late)].join("\n") + "\n");
