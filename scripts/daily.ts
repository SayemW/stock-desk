// Downloads one session's data for all stocks, works out the ratings and writes the files to publish:
//   DATA_DIR=... node scripts/daily.ts OUT_DIR
// What DATA_DIR holds from the day before is added to. Ends with an error unless the day is whole.
import { mkdirSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { readNewReleases } from "./daily-adjusted.ts";
import { changesSince, checkDay, lastKnown, type Downloaded } from "./daily-facts.ts";
import { jsonFile, tableFile } from "./daily-files.ts";
import { adjustedToPublish } from "../src/server/adjusted-release.ts";
import { download, keptPrices, storedExtras } from "../src/server/bulk.ts";
import { downloadCompanies } from "../src/server/companies.ts";
import { db } from "../src/server/db.ts";
import { allFound, foundOn, openOn } from "../src/server/found-splits.ts";
import { downloadShareCounts } from "../src/server/share-counts.ts";
import { canLookUp, findIpos, ipoDays, recentSince } from "../src/server/ipo.ts";
import { rankAll } from "../src/server/rankings.ts";
import { allSymbols } from "../src/server/symbols.ts";
import { ownFiles } from "../src/server/sec.ts";
import { history, updatedHistory } from "../src/server/yahoo.ts";
import { closedAt, lastClosedSession } from "../src/shared/calendar.ts";
import { MANIFEST_FORMAT, type Manifest } from "../src/shared/manifest.ts";
import type { History } from "../src/shared/types.ts";

/** Minutes after the close by which late trades are in the day's bar. */
const SETTLED = 60;
/** Published only when the project's owner has turned it on: the prices are Yahoo's. */
const WITH_PRICES = process.env.PUBLISH_PRICES === "yes";

const progress = (what: string) => (done: number, total: number) => {
  if (done % 500 === 0 || done === total) console.log(`${what}: ${done} of ${total}`);
};

/** Prices up to `session`: a run that starts late may also be given a later day. */
async function pricesUpTo(symbol: string, session: string): Promise<History> {
  const all = await updatedHistory(symbol, keptPrices(symbol));
  return { ...all, bars: all.bars.filter((b) => b.time <= session) };
}

/** Brings the stored prices and figures up to `session`. Those that failed are tried once more. */
async function bringUpToDate(symbols: string[], session: string) {
  const since = closedAt(session) + SETTLED * 60_000;
  for (const name of ["Prices", "Prices, again"]) {
    await download(symbols, (s) => pricesUpTo(s, session), { since, progress: progress(name) });
  }
  const days = [...storedExtras().values()], known = days.filter((d) => d.firstTradeDate).length;
  console.log(`First trading day known for ${known} of ${days.length} stocks with prices`);
  const said = (list: string[]) => `${list.length}${list.length ? ` (${list.join(", ")})` : ""}`;
  console.log(`Unlisted splits found on their first day: ${said(foundOn(session))}; jumps that nothing explains yet: ${said(openOn(session))}`);
  // After the prices: earnings per share depend on the splits.
  for (const name of ["Figures", "Figures, again"]) await downloadCompanies(symbols, { since, progress: progress(name) });
  console.log(`Reports that SEC's data lacks, asked for by their own files: ${ownFiles.read}, not had: ${ownFiles.absent}`);
  // After the figures, which have just asked who filed something new.
  await readNewReleases(symbols);
  await downloadShareCounts(await allSymbols(), { progress: progress("Share counts") });
  await lookForIpos(session);
}

/** Asks SEC only about new stocks, and never fails the day: those not found out are asked for again the next. */
async function lookForIpos(session: string) {
  if (!(await canLookUp())) return void console.log("IPOs: SEC's list of companies can't be had just now, so nothing was looked up");
  const since = recentSince(session);
  const listed = [...storedExtras()].flatMap(([symbol, { firstTradeDate }]) => (firstTradeDate && firstTradeDate >= since ? [{ symbol, firstTrade: firstTradeDate }] : []));
  const { failed, left } = await findIpos(listed, session);
  console.log(`IPOs: ${Object.keys(ipoDays(listed.map((l) => l.symbol))).length} among ${listed.length} stocks of the last three years; ${failed} failed, ${left} not asked`);
}

async function writeFiles(day: Downloaded, out: string): Promise<Manifest> {
  rmSync(out, { recursive: true, force: true });
  mkdirSync(out, { recursive: true });
  const files = await Promise.all([
    tableFile(db, "companies", day.symbols, out),
    jsonFile("ratings", { day: day.session, ...day.rankings, found: allFound(), ipos: ipoDays(day.symbols), adjusted: adjustedToPublish(day.symbols) }, out).then((file) => ({ kind: "ratings" as const, ...file })),
    ...(WITH_PRICES ? [tableFile(db, "prices", day.symbols, out)] : []),
  ]);
  const { prices, companies } = day.facts;
  return {
    format: MANIFEST_FORMAT, day: day.session, built: new Date().toISOString(),
    counts: { symbols: day.symbols.length, prices: prices.ok, companies: companies.ok }, failed: day.failed, files,
  };
}

const out = process.argv[2];
if (!out) throw new Error("Say where to write the files");
const session = lastClosedSession(Date.now(), SETTLED);
console.log(`Building ${session}${WITH_PRICES ? ", prices included" : ", without the prices"}.`);
// Yesterday's list may still be stored, without the day's new listings.
const symbols = (await allSymbols(3_600_000)).map((s) => s.symbol);
const wanted = new Set(symbols), before = lastKnown(db, wanted);
// Kept from here on: an hour later Yahoo may have its latest day empty for a while.
await history("^GSPC");
await bringUpToDate(symbols, session);
console.log(changesSince(before, lastKnown(db, wanted)));
const index = (await history("^GSPC")).bars.filter((b) => b.time <= session);
const day = checkDay(db, { session, symbols, index, rankings: await rankAll(symbols, index) });
// Last, so that a folder with a manifest is a whole day.
const manifest = await writeFiles(day, out);
writeFileSync(join(out, "manifest.json"), JSON.stringify(manifest, null, 2));
console.log(JSON.stringify({ ...manifest, failed: manifest.failed.length }, null, 2));
