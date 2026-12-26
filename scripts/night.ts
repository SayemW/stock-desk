// Makes all that a night sends to the host, from the day's release and from Yahoo's prices:
//   DATA_DIR=... node scripts/night.ts NEW_FOLDER [PAST_DAYS] [HISTORY_FOLDER] [early|quick|first]
// It leaves there `files/`, the night's `name`, and `past.sql` with the latest PAST_DAYS (see ready-past.ts).
// With HISTORY_FOLDER it goes on from the kept history there, and leaves there what the evening adds (history.ts).
// Every stock is fetched whole. With `quick` the prices come by few requests, for a try: nothing of that is left for the history.
// With `early` the figures may be those of the release before, as SEC's part takes longer: the night's name says so then.
// With `first` it's the round minutes after the bell: as `quick`, only over a history up to the session before, and without the day's volumes.
// It asks SEC nothing and needs no key. All of it holds prices: it goes to the host and nowhere else.
// Ends with an error unless the night is whole, and then nothing is to be sent.
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { setTimeout } from "node:timers/promises";
import { checkDay, listedSince, takeIndexes, withoutDay } from "./daily-facts.ts";
import { loadKept, saveEvening } from "./history-file.ts";
import { mustBeNew, writeSet } from "./ready.ts";
import { readCount, writePast } from "./ready-past.ts";
import { allBars, download, withoutVolumes } from "../src/server/bulk.ts";
import { db } from "../src/server/db.ts";
import { takeAll, takeEvening } from "../src/server/evening.ts";
import { allFound, isLarge, openOn, takeFound, type Found } from "../src/server/found-splits.ts";
import { takeOwners } from "../src/server/owners.ts";
import { publishedState, updatePublished } from "../src/server/published.ts";
import { ownRanks, rank, storedIndex } from "../src/server/refresh.ts";
import { allCounts, downloadShareCounts, takeCounts, type KeptCount } from "../src/server/share-counts.ts";
import { allSymbols } from "../src/server/symbols.ts";
import { history, recentHistory } from "../src/server/yahoo.ts";
import { closedAt, lastClosedSession, sessionBefore } from "../src/shared/calendar.ts";
import type { RawStock } from "../src/shared/kept.ts";
import { AFTER_BELL, isMorning, SETTLED } from "../src/shared/night-due.ts";
import { AGAIN, EARLY, FIRST, nameOfNight } from "../src/shared/ready.ts";

const progress = (what: string) => (done: number, total: number) => {
  if (done % 500 === 0 || done === total) console.log(`${what}: ${done} of ${total}`);
};

/**
 * The release of the session, as the prices of one day and the figures of another don't go together. Only the rounds
 * before the whole night may take the one before: its ratings are worked out here from the new prices and those figures. True if it did.
 */
async function takeRelease(session: string, mayBeBefore: boolean): Promise<boolean> {
  await updatePublished();
  const day = publishedState()?.day ?? "none", isBefore = mayBeBefore && day === sessionBefore(session);
  if (day !== session && !isBefore) throw new Error(`The release of ${session} isn't out; the newest is ${day}`);
  console.log(`With the figures of the release of ${day}${isBefore ? ", as SEC's part isn't done" : ""}`);
  return isBefore;
}

/** On an empty machine there are none from before to go on with: a file that is there and can't be had ends the night. */
async function takePublishedOwners() {
  const isTaken = await takeOwners().catch(async (error: unknown) => {
    console.warn(`Owners, again in a minute: ${(error as Error).message}`);
    await setTimeout(60_000);
    return takeOwners();
  });
  console.log(isTaken ? "The owners are in" : "No newer owners are published");
}

/**
 * Up to `session`, also while the next one is under way. Those that failed are tried once more, and at the
 * end those that jumped are asked for again: Yahoo lists some splits only late in the evening.
 */
async function takePrices(symbols: string[], session: string) {
  const since = closedAt(session) + SETTLED * 60_000;
  const upTo = async (symbol: string) => {
    const all = await recentHistory(symbol);
    return { ...all, bars: all.bars.filter((b) => b.time <= session) };
  };
  for (const name of ["Prices", "Prices, again"]) await download(symbols, upTo, { since, progress: progress(name) });
  const jumped = new Set(openOn(session));
  for (const [symbol, bars] of allBars(symbols)) if (bars.at(-1)?.time === session && isLarge(bars)) jumped.add(symbol);
  await download([...jumped], upTo, { since: Date.now() });
  console.log(`${jumped.size} stocks jumped and were asked for again; nothing explains it for ${openOn(session).length}: ${openOn(session).join(", ")}`);
}

/** Minutes after the bell. */
async function takeFirst(symbols: string[], session: string, stocks: ReadonlyMap<string, RawStock>, day = "none") {
  if (day !== sessionBefore(session)) throw new Error(`The kept history isn't that of the session before, but of ${day}`);
  await takeEvening(symbols, session, stocks, "first");
  withoutVolumes(session);
}

/** From the history that is kept, or without one where there is none yet. Gives what leaves there what the evening adds. */
async function takeKept(symbols: string[], session: string, historyFolder: string): Promise<() => void> {
  const made = new Date().toISOString().slice(0, 16), kept = loadKept(historyFolder);
  // One that is ahead, as when an older night is made again, can't be gone on from.
  const had = kept && kept.day <= session ? kept : null, isThere = had?.day === session;
  takeFound(had?.beside.found as Partial<Found> | undefined);
  takeCounts(had?.beside.counts as KeptCount[] | undefined);
  const stocks = had?.stocks ?? new Map();
  if (stage === "quick") await takeEvening(symbols, session, stocks, isThere ? "again" : "evening");
  if (stage === "first") await takeFirst(symbols, session, stocks, had?.day);
  if (stage && stage !== "early") return () => console.log("By few requests: nothing of it is kept");
  const prices = await takeAll(symbols, session, stocks);
  const there = symbols.filter((s) => prices.whole.has(s) || had?.stocks.has(s)), before = JSON.stringify(allCounts());
  return () => {
    const counts = allCounts();
    // Nothing to add where the history had all of it already.
    if ((kept && !had) || (isThere && !prices.whole.size && ![...prices.changed.values()].some((days) => days.length) && JSON.stringify(counts) === before)) return;
    saveEvening(historyFolder, { made, day: session, ...prices, beside: { found: allFound(), counts }, symbols: there });
  };
}

/** With the time in UTC at which the set was made. */
const nameOf = (session: string, isLate: boolean, now = new Date()) =>
  nameOfNight(session, now.toISOString().slice(11, 16).replace(":", "")) + (stage === "first" ? FIRST : isEarly ? EARLY : (isLate || openOn(session).length) && !inMorning ? AGAIN : "");

const [folder, pastDays = "0", historyFolder, stage] = process.argv.slice(2);
if (!folder || (stage && !["early", "quick", "first"].includes(stage))) throw new Error("Say where to put the night, and of its stage only `early`, `quick` or `first`");
if (stage === "first" && !historyFolder) throw new Error("The first round goes by the kept history: say where it is");
// Before an hour of downloads.
const howMany = pastDays === "0" ? 0 : readCount(pastDays);
mustBeNew(folder);
// As it begins: one made in the morning is not made again.
const inMorning = isMorning(Date.now());
const session = lastClosedSession(Date.now(), stage === "first" ? AFTER_BELL : SETTLED);
const isEarly = await takeRelease(session, !!stage);
await takeIndexes(session, history);
await takePublishedOwners();
const all = await allSymbols(), symbols = all.map((s) => s.symbol);
const fresh = listedSince(db, symbols);
if (fresh.length) console.log(`Listed since the release was made, so without figures yet: ${fresh.join(", ")}`);
const saveLean = historyFolder ? await takeKept(symbols, session, historyFolder) : await takePrices(symbols, session);
await downloadShareCounts(all, { progress: progress("Share counts") });
await rank();
const { failed } = checkDay(db, { session, symbols, index: await storedIndex(), rankings: ownRanks() });
console.log(`${session} is whole; ${failed.length} stocks keep older prices or figures.`);
for (const line of withoutDay(allBars(symbols), session)) console.log(line);
mkdirSync(folder, { recursive: true });
const isLate = await writeSet(join(folder, "files"));
// Before SEC's part they'd hold the figures of the release before.
if (howMany && !isEarly) await writePast(join(folder, "past.sql"), howMany);
saveLean?.();
// Last, so that a folder with a name is a whole night.
writeFileSync(join(folder, "name"), nameOf(session, isLate));
process.exit(0);
