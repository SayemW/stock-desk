// Which stocks first traded in the last three years came by an IPO, in two steps, as only the second needs the address:
//   DATA_DIR=... [COMPANIES="A B"] node scripts/ipos.ts listed LISTED.json      asks Yahoo for first trading days
//   DATA_DIR=... SEC_CONTACT=<address> node scripts/ipos.ts sec LISTED.json OUT.csv
// The log is public: it gives counts, and never an error's own text.
import { readFileSync, writeFileSync } from "node:fs";
import { firstTrades } from "../src/server/first-trades.ts";
import { findIpos, storedIpos, type Listed } from "../src/server/ipo.ts";
import { SEC_CONTACT } from "../src/server/config.ts";
import { tickerList } from "../src/server/sec.ts";
import { allSymbols } from "../src/server/symbols.ts";
import { daysAfter } from "../src/shared/periods.ts";

for (const kind of ["uncaughtException", "unhandledRejection"] as const) {
  process.on(kind, () => {
    console.log("It stopped on an error of its own. What was found is kept.");
    process.exit(1);
  });
}

const today = new Date().toISOString().slice(0, 10);
const since = daysAfter(today, -3 * 366);

async function writeListed(path: string) {
  const only = (process.env.COMPANIES ?? "").split(/\s+/).filter(Boolean);
  const symbols = only.length ? only : (await allSymbols()).map((s) => s.symbol);
  const listed: Listed[] = [];
  let known = 0;
  for await (const { days } of firstTrades(symbols)) {
    known += days.size;
    for (const [symbol, firstTrade] of days) if (firstTrade >= since) listed.push({ symbol, firstTrade });
  }
  console.log(`${symbols.length} stocks: ${listed.length} first traded since ${since}, ${symbols.length - known} without a first day.`);
  writeFileSync(path, JSON.stringify(listed));
}

async function writeIpos(listed: Listed[], path: string) {
  // Without it most companies would seem unknown to SEC.
  if (SEC_CONTACT && !(await tickerList())) {
    console.log("SEC's list of companies can't be had just now, so nothing was looked up.");
    process.exit(1);
  }
  const { failed, left } = await findIpos(listed, today);
  const wanted = new Set(listed.map((l) => l.symbol));
  const rows = storedIpos().filter((r) => wanted.has(r.symbol));
  for (const [kind, of] of Map.groupBy(rows, (r) => r.kind)) console.log(`${kind}: ${of.length}`);
  console.log(`Failed: ${failed}. Not asked: ${left}.`);
  writeFileSync(path, ["symbol,first_trade,ipo,kind", ...rows.map((r) => [r.symbol, r.firstTrade, r.day ?? "", r.kind].join(","))].join("\n") + "\n");
  if (left) process.exitCode = 1;
}

const [step, list, out] = process.argv.slice(2);
if (step === "listed" && list) await writeListed(list);
else if (step === "sec" && list && out) await writeIpos(JSON.parse(readFileSync(list, "utf8")) as Listed[], out);
else throw new Error("Say which step, and where the files are");
