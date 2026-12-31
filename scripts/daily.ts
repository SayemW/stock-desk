// Downloads one session's data for all stocks, works out the ratings and writes the files to publish:
//   DATA_DIR=... node scripts/daily.ts OUT_DIR
// What DATA_DIR holds from the day before is added to. Ends with an error unless the day is whole.
import { behind, behindSummary, newestQuarters } from "./adjusted-behind.ts";
import { growthSummary } from "./adjusted-growth.ts";
import { looks, officialIn } from "./adjusted-looks.ts";
import { readNewReleases } from "./daily-adjusted.ts";
import { farFrom, salesKnown, splitsGone, splitsKnown } from "./daily-changes.ts";
import { changesSince, checkDay, lastKnown } from "./daily-facts.ts";
import { writePublic } from "./public-files.ts";
import { modeOf, whomToAsk } from "./sec-due.ts";
import * as adjusted from "../src/server/adjusted.ts";
import { download, keptPrices, storedExtras } from "../src/server/bulk.ts";
import { downloadCompanies, FROM_SEC, keptFigures } from "../src/server/companies.ts";
import { db } from "../src/server/db.ts";
import { foundOn, openOn } from "../src/server/found-splits.ts";
import { putGivenQuarters } from "../src/server/given-quarters.ts";
import { sayOdd } from "../src/server/odd-splits.ts";
import { downloadShareCounts } from "../src/server/share-counts.ts";
import { ownRanks, rank } from "../src/server/refresh.ts";
import { allSymbols } from "../src/server/symbols.ts";
import { unfitRows } from "../src/server/cover-rows.ts";
import { olderCovers, ownFiles } from "../src/server/own-files.ts";
import { underFormer } from "../src/server/sec.ts";
import { history, updatedHistory } from "../src/server/yahoo.ts";
import { closedAt, lastClosedSession } from "../src/shared/calendar.ts";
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
  const { state, report } = await whomToAsk(symbols, modeOf(process.env.SEC_LISTS)), source = { ...FROM_SEC, state };
  // After the prices: earnings per share depend on the splits.
  for (const name of ["Figures", "Figures, again"]) await downloadCompanies(symbols, { source, since, progress: progress(name) });
  // The figures of a stock go by its splits since it was listed, which are more than come with its prices.
  sayOdd();
  console.log(`Reports that SEC's data lacks, asked for by their own files: ${ownFiles.read}, not had: ${ownFiles.absent}, without accounts: ${ownFiles.empty}; companies with as many as are read: ${ownFiles.full}; with earnings per share by class from there: ${ownFiles.byClass}`);
  console.log(`Covers of reports read for their number of shares by class: ${ownFiles.covers}, in ${Math.round(olderCovers.spent / 60_000)} minutes of both workers; companies with some left for the next night: ${ownFiles.unread}`);
  console.log(`Share counts whose row in cover-rows.ts no longer fits the report: ${said([...unfitRows].sort())}`);
  console.log(`Without a ticker at SEC, or their new parent without earnings or sales, so with the figures of the company of that name: ${said([...underFormer.keys()].sort())}`);
  console.log(`Had reports and SEC gives none now, so with the figures from before: ${said([...keptFigures].sort())}`);
  report();
  // After the figures, which have just asked who filed something new. What stays as it was does so here, too.
  await readNewReleases(symbols.filter((s) => !keptFigures.has(s)), { read: (symbol) => adjusted.bringUpToDate(symbol, { ...adjusted.FROM_SEC, state }) });
  putGivenQuarters();
  await downloadShareCounts(await allSymbols(), { progress: progress("Share counts") });
}

const out = process.argv[2];
if (!out) throw new Error("Say where to write the files");
const session = lastClosedSession(Date.now(), SETTLED);
console.log(`Building ${session}${WITH_PRICES ? ", prices included" : ", without the prices"}.`);
// Yesterday's list may still be stored, without the day's new listings.
const symbols = (await allSymbols(3_600_000)).map((s) => s.symbol);
const wanted = new Set(symbols), before = lastKnown(db, wanted), sales = salesKnown(db, wanted), splits = splitsKnown(db, wanted), shownBefore = adjusted.allAdjusted();
// Kept from here on: an hour later Yahoo may have its latest day empty for a while.
await history("^GSPC");
await bringUpToDate(symbols, session);
console.log(changesSince(before, lastKnown(db, wanted)));
console.log(farFrom(sales, salesKnown(db, wanted)));
console.log(splitsGone(db, splits, splitsKnown(db, wanted)));
const shown = adjusted.allAdjusted();
console.log(behindSummary(behind(newestQuarters(db, wanted), shown, adjusted.quarterRows()), shown.size));
console.log(growthSummary(adjusted.withoutGrowth()));
console.log(looks(shownBefore, shown, officialIn(db)));
const index = (await history("^GSPC")).bars.filter((b) => b.time <= session);
// As the website and the app do it, so that the same data gives the same ratings.
await rank();
const day = checkDay(db, { session, symbols, index, rankings: ownRanks() });
const manifest = await writePublic(day, out, WITH_PRICES);
console.log(JSON.stringify({ ...manifest, failed: manifest.failed.length }, null, 2));
