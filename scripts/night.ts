// Makes all that a night sends to the host, from the day's release and from Yahoo's prices:
//   DATA_DIR=... node scripts/night.ts NEW_FOLDER [PAST_DAYS] [HISTORY_FOLDER] [early]
// It leaves there `files/`, the night's `name`, and `past.sql` with the latest PAST_DAYS (see ready-past.ts).
// With HISTORY_FOLDER it goes on from the kept history there, and leaves there what the evening adds (history.ts).
// With `early` the figures may be those of the release before, as SEC's part takes longer: the night's name says so then.
// With SENT, the file that night-due.ts leaves, it says when the next evening's data can be expected.
// It asks SEC nothing and needs no key. All of it holds prices: it goes to the host and nowhere else.
// Ends with an error unless the night is whole, and then nothing is to be sent.
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { setTimeout } from "node:timers/promises";
import { checkDay, takeIndexes } from "./daily-facts.ts";
import { loadKept, saveEvening } from "./history-file.ts";
import { mustBeNew, writeSet } from "./ready.ts";
import { loadSent, timesOf } from "./night-times.ts";
import { readCount, writePast } from "./ready-past.ts";
import { allBars, download } from "../src/server/bulk.ts";
import { db } from "../src/server/db.ts";
import { takeEvening } from "../src/server/evening.ts";
import { allFound, isLarge, openOn, takeFound, type Found } from "../src/server/found-splits.ts";
import { setTimes } from "../src/server/ready-times.ts";
import { takeOwners } from "../src/server/owners.ts";
import { publishedState, updatePublished } from "../src/server/published.ts";
import { ownRanks, rank, storedIndex } from "../src/server/refresh.ts";
import { allCounts, downloadShareCounts, takeCounts, type KeptCount } from "../src/server/share-counts.ts";
import { allSymbols } from "../src/server/symbols.ts";
import { history, recentHistory } from "../src/server/yahoo.ts";
import { closedAt, lastClosedSession, sessionBefore } from "../src/shared/calendar.ts";
import { isMorning, SETTLED } from "../src/shared/night-due.ts";
import { AGAIN, EARLY, nameOfNight } from "../src/shared/ready.ts";

const progress = (what: string) => (done: number, total: number) => {
  if (done % 500 === 0 || done === total) console.log(`${what}: ${done} of ${total}`);
};

/**
 * The release of the session, as the prices of one day and the figures of another don't go together. Only an early
 * night may take the one before: its ratings are worked out here from the new prices and those figures. True if it did.
 */
async function takeRelease(session: string, mayBeBefore: boolean): Promise<boolean> {
  await updatePublished();
  const day = publishedState()?.day ?? "none", isBefore = mayBeBefore && day === sessionBefore(session);
  if (day !== session && !isBefore) throw new Error(`The release of ${session} isn't out; the newest is ${day}`);
  if (isBefore) console.log(`An early night: its figures are those of ${day}`);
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

/** The lean way: from the history that is kept, or the long way by itself where there is none. Gives what leaves there what it adds. */
async function takeLean(symbols: string[], session: string, historyFolder: string): Promise<() => void> {
  const made = new Date().toISOString().slice(0, 16), kept = loadKept(historyFolder);
  // One that is ahead, as when an older night is made again, can't be gone on from.
  const had = kept && kept.day <= session ? kept : null, isThere = had?.day === session;
  takeFound(had?.beside.found as Partial<Found> | undefined);
  takeCounts(had?.beside.counts as KeptCount[] | undefined);
  const prices = await takeEvening(symbols, session, had?.stocks ?? new Map(), isThere);
  const there = symbols.filter((s) => prices.whole.has(s) || had?.stocks.has(s)), before = JSON.stringify(allCounts());
  return () => {
    const counts = allCounts();
    // Nothing to add where the history had all of it already.
    if ((kept && !had) || (isThere && !prices.whole.size && ![...prices.changed.values()].some((days) => days.length) && JSON.stringify(counts) === before)) return;
    saveEvening(historyFolder, { made, day: session, ...prices, beside: { found: allFound(), counts }, symbols: there });
  };
}

/** With the time in UTC at which the set was made. */
const nameOf = (session: string, now = new Date()) =>
  nameOfNight(session, now.toISOString().slice(11, 16).replace(":", "")) + (isEarly ? EARLY : openOn(session).length && !inMorning ? AGAIN : "");

const [folder, pastDays = "0", historyFolder, stage] = process.argv.slice(2);
if (!folder || (stage && stage !== "early")) throw new Error("Say where to put the night, and of its stage only `early`");
// Before an hour of downloads.
const howMany = pastDays === "0" ? 0 : readCount(pastDays);
mustBeNew(folder);
// As it begins: one made in the morning is not made again.
const inMorning = isMorning(Date.now());
const session = lastClosedSession(Date.now(), SETTLED);
const isEarly = await takeRelease(session, stage === "early");
await takeIndexes(session, history);
await takePublishedOwners();
const all = await allSymbols(), symbols = all.map((s) => s.symbol);
const saveLean = historyFolder ? await takeLean(symbols, session, historyFolder) : await takePrices(symbols, session);
await downloadShareCounts(all, { progress: progress("Share counts") });
await rank();
const { failed } = checkDay(db, { session, symbols, index: await storedIndex(), rankings: ownRanks() });
console.log(`${session} is whole; ${failed.length} stocks keep older prices or figures.`);
// One that failed isn't the same as one that came without the day: some didn't trade, and at some hours Yahoo leaves a day out.
const without = [...allBars(symbols)].flatMap(([symbol, bars]) => (bars.at(-1)?.time === session ? [] : [symbol]));
console.log(`${symbols.length - without.length} stocks have that day, ${without.length} don't: ${without.slice(0, 50).join(", ")}${without.length > 50 ? " …" : ""}`);
// By the way that this night was made, as the next one goes the same.
const sent = loadSent(process.env.SENT);
if (sent) setTimes(session, timesOf(sent, !!historyFolder));
mkdirSync(folder, { recursive: true });
await writeSet(join(folder, "files"));
if (howMany) await writePast(join(folder, "past.sql"), howMany);
saveLean?.();
// Last, so that a folder with a name is a whole night.
writeFileSync(join(folder, "name"), nameOf(session));
process.exit(0);
