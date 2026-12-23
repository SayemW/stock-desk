// Writes what puts the latest past days into the host's database, in place of what there is of them:
//   DATA_DIR=... node scripts/ready-past.ts OUT.sql [HOW_MANY]
// They never change, so more than the latest one is only for nights that were left out, and all of them, 250,
// for a new database. The file holds prices: it goes to the host (`wrangler d1 execute --file`) and nowhere else.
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

/** By the last ranking. Each day takes some seconds to work out. */
export async function writePast(out: string, howMany: number) {
  const { days, first } = await pastDays(), wanted = days.slice(-howMany);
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
}

/** A number above nothing, as it was typed. */
export function readCount(text: string): number {
  if (!/^[1-9]\d{0,2}$/.test(text)) throw new Error("Say how many days, as in 10");
  return Number(text);
}

if (import.meta.main) {
  const [out, howMany = "1"] = process.argv.slice(2);
  if (!out) throw new Error("Say which file to write");
  const count = readCount(howMany);
  await rank();
  await writePast(out, count);
  process.exit(0);
}
