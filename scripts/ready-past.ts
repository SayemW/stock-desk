// Writes what puts past days into the host's database. Each is made once and never changes:
//   DATA_DIR=... node scripts/ready-past.ts OUT.sql [FIRST_DAY [LAST_DAY]]
// Without days it's all that can be shown; a night only needs the latest of them. The file holds prices: it
// goes to the host (`wrangler d1 execute --file`) and nowhere else.
import { appendFileSync, writeFileSync } from "node:fs";
import { bulkSplits } from "../src/server/bulk.ts";
import { past, pastDays } from "../src/server/past.ts";
import { daySql, forgetSql } from "../src/server/past-sql.ts";
import { stocksOf } from "../src/server/measures.ts";
import { pastFile } from "../src/server/ready-files.ts";
import { zip } from "../src/server/ready-set.ts";
import { priceStatus, rank } from "../src/server/refresh.ts";
import { listedReports } from "../src/server/reports.ts";
import { allSymbols } from "../src/server/symbols.ts";
import { splitsFile } from "../src/shared/ready-past.ts";

const [out, from = "", to = "9999"] = process.argv.slice(2);
if (!out) throw new Error("Say which file to write");
await rank();
const { days, first } = await pastDays(), wanted = days.filter((day) => day >= from && day <= to);
if (!wanted.length) throw new Error("No past day to be shown is among those");
if (!((await priceStatus()).complete)) throw new Error("The prices aren't all there");
const stocks = (await allSymbols()).map(({ symbol }) => ({ symbol, splits: bulkSplits(symbol) }));
// Only a new file: by mistake it may be the name of something else.
writeFileSync(out, forgetSql(first), { flag: "wx" });
let sum = 0;
for (const day of wanted) {
  const { ranks, measured, reports } = await past(day);
  const { body } = zip(`past/${day}`, pastFile(stocksOf(ranks, measured), listedReports(reports), splitsFile(stocks, day)));
  appendFileSync(out, daySql(day, body));
  sum += body.length;
}
console.log(`${wanted.length} past days, ${(sum / 1e6).toFixed(1)} MB zipped`);
process.exit(0);
