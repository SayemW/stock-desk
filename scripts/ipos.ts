// Which stocks first traded in the last three years came by an IPO, in two steps, as only the second needs the address:
//   DATA_DIR=... [COMPANIES="A B"] node scripts/ipos.ts listed LISTED.json      asks Yahoo for first trading days
//   DATA_DIR=... SEC_CONTACT=<address> node scripts/ipos.ts sec LISTED.json OUT.csv
// The log is public: it gives counts, and never an error's own text.
import { readFileSync, writeFileSync } from "node:fs";
import { findIpos, storedIpos, type Listed } from "../src/server/ipo.ts";
import { allSymbols } from "../src/server/symbols.ts";
import { bulk, parseChart, yahooName } from "../src/server/yahoo.ts";
import { daysAfter } from "../src/shared/periods.ts";

for (const kind of ["uncaughtException", "unhandledRejection"] as const) {
  process.on(kind, () => {
    console.log("It stopped on an error of its own. What was found is kept.");
    process.exit(1);
  });
}

const today = new Date().toISOString().slice(0, 10);
const since = daysAfter(today, -3 * 366);

async function firstTrade(symbol: string): Promise<string | null> {
  const url = `https://query1.finance.yahoo.com/v8/finance/chart/${encodeURIComponent(yahooName(symbol))}?range=5d&interval=1d`;
  return parseChart(symbol, await (await bulk(url)).json() as Parameters<typeof parseChart>[1]).firstTradeDate;
}

async function writeListed(path: string) {
  const only = (process.env.COMPANIES ?? "").split(/\s+/).filter(Boolean);
  const symbols = only.length ? only : (await allSymbols()).map((s) => s.symbol);
  const listed: Listed[] = [];
  let failed = 0, unknown = 0;
  for (const symbol of symbols) {
    const day = await firstTrade(symbol).catch(() => (failed++, undefined));
    if (day === null) unknown++;
    if (day && day >= since) listed.push({ symbol, firstTrade: day });
  }
  console.log(`${symbols.length} stocks: ${listed.length} first traded since ${since}, ${unknown} without a first day, ${failed} failed.`);
  writeFileSync(path, JSON.stringify(listed));
}

async function writeIpos(listed: Listed[], path: string) {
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
