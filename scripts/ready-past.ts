// Writes what puts past days into the host's database: those it lacks, the latest first, at most MOST of them.
// So a night that was left out mends itself, and a new database fills up within some nights.
//   node scripts/ready-past.ts                                    says what to ask the database
//   DATA_DIR=... node scripts/ready-past.ts OUT.sql HAS.json [MOST]    HAS.json is its answer
// The file holds prices: it goes to the host (`wrangler d1 execute --file`) and nowhere else.
import { appendFileSync, readFileSync, writeFileSync } from "node:fs";
import { bulkSplits } from "../src/server/bulk.ts";
import { past, pastDays } from "../src/server/past.ts";
import { daySql, forgetSql, lackingDays, WHOLE_DAYS } from "../src/server/past-sql.ts";
import { stocksOf } from "../src/server/measures.ts";
import { pastFile } from "../src/server/ready-files.ts";
import { zip } from "../src/server/ready-set.ts";
import { priceStatus, rank } from "../src/server/refresh.ts";
import { listedReports } from "../src/server/reports.ts";
import { allSymbols } from "../src/server/symbols.ts";
import { splitsFile } from "../src/shared/ready-past.ts";

/** Each takes some seconds to work out. */
const MOST = 50;

const [out, has, most = String(MOST)] = process.argv.slice(2);
if (!out) {
  console.log(WHOLE_DAYS);
  process.exit(0);
}
if (!has || !(Number(most) > 0)) throw new Error("Say which file to write, where the database's answer is, and how many days at most");
const answer = JSON.parse(readFileSync(has, "utf8")) as unknown;
await rank();
const { days, first } = await pastDays(), lacking = lackingDays(days, answer), wanted = lacking.slice(-Number(most));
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
console.log(`${wanted.length} past days, ${(sum / 1e6).toFixed(1)} MB zipped; ${lacking.length - wanted.length} more are lacking`);
process.exit(0);
