// Writes the files of past days, for the host to give out. Each is made once and never changes:
//   DATA_DIR=... node scripts/ready-past.ts OUT_DIR [FIRST_DAY [LAST_DAY]]
// Without days it's all that can be shown; a night only needs the latest of them. The files hold prices, too.
import { existsSync, mkdirSync, readdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { bulkSplits } from "../src/server/bulk.ts";
import { past, pastDays } from "../src/server/past.ts";
import { stocksOf } from "../src/server/measures.ts";
import { pastFile } from "../src/server/ready-files.ts";
import { zip } from "../src/server/ready-set.ts";
import { priceStatus, rank } from "../src/server/refresh.ts";
import { listedReports } from "../src/server/reports.ts";
import { allSymbols } from "../src/server/symbols.ts";
import { splitsFile } from "../src/shared/ready-past.ts";

const MOST = 1_800_000;
const [out, from = "", to = "9999"] = process.argv.slice(2);
if (!out) throw new Error("Say where to write the files");
if (existsSync(out) && readdirSync(out).length) throw new Error("That folder isn't empty. Name a new one");
await rank();
const { days } = await pastDays(), wanted = days.filter((day) => day >= from && day <= to);
if (!wanted.length) throw new Error("No past day to be shown is among those");
if (!((await priceStatus()).complete)) throw new Error("The prices aren't all there");
const stocks = (await allSymbols()).map(({ symbol }) => ({ symbol, splits: bulkSplits(symbol) }));
mkdirSync(join(out, "past"), { recursive: true });
let sum = 0;
for (const day of wanted) {
  const { ranks, measured, reports } = await past(day);
  const { path, body } = zip(`past/${day}`, pastFile(stocksOf(ranks, measured), listedReports(reports), splitsFile(stocks, day)));
  // It goes into one row at the host, which takes 2 MB.
  if (body.length > MOST) throw new Error(`${path} has ${body.length} bytes zipped, and ${MOST} is the most`);
  writeFileSync(join(out, path), body);
  sum += body.length;
}
console.log(`${wanted.length} past days, ${(sum / 1e6).toFixed(1)} MB zipped`);
process.exit(0);
