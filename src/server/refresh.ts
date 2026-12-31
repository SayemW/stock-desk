// Brings all stocks' data up to date, and works out from it what needs every stock.
import { combine, priceParts, type Grades } from "../shared/combined.ts";
import { companyGrades } from "./company-grades.ts";
import { strengthBuilder, type RatingReport } from "../shared/strength.ts";
import { PUBLISHED, SEC } from "./config.ts";
import { bulkStatus, commonDay, covers, holdEarly, keptPrices, lastDays, storedDay, tradedDays } from "./bulk.ts";
import { blankChecksOf, listed } from "./company-shares.ts";
import { allCompanies, companyStatus, downloadCompanies } from "./companies.ts";
import { currentGroups, groupsBuilder, receiptsOf } from "./groups.ts";
import { measuresBuilder, type Ranks } from "./measures.ts";
import { isFirst, isStep, likelyFirst, unsettled } from "./first-start.ts";
import { giveWay } from "./give-way.ts";
import { settleVolumes } from "./settle-volumes.ts";
import { arrived, arriving, coming, stopped } from "./arriving.ts";
import { catchUp, downloadAll, dueSession, fillLost, isFinal, lacking, lackingLoaded, lostAmong, takeMissing, withoutDay, withoutHours } from "./catch-up.ts";
import { readPrices, type Collector } from "./pass.ts";
import { updateOwners } from "./owners.ts";
import { fillFirstTrades } from "./first-trades.ts";
import { covered, lateSince, publishedRanks, publishedState, updatePublished } from "./published.ts";
import { closesCount, closesOnly, downloadCloses, forgetCloses, forgetEarly, hasCloses, knownCloses, knownRange, wholeFirst } from "./closes.ts";
import { noteReady } from "./ready-times.ts";
import { buildReports, reportsBuilder } from "./reports.ts";
import { areCounted, downloadShareCounts } from "./share-counts.ts";
import { repairStored } from "./stored-repair.ts";
import { allSymbols } from "./symbols.ts";
import { untradedOn } from "./untraded.ts";
import { history, recentHistory } from "./yahoo.ts";
import { sessionBefore } from "../shared/calendar.ts";
import { isAwaited } from "../shared/due.ts";
import { currentSession, lastSessions, withKnownCloses } from "../shared/catch-up.ts";
import type { Bar, Company, SymbolInfo } from "../shared/types.ts";

export const INDEX = "^GSPC";

let ratings: RatingReport = null;
let waits = false;
/** For the app, which fetches the counts last. The daily build has them before it ranks, and goes on without where Yahoo refuses. */
export const waitForCounts = () => { waits = true; holdEarly(); };
/** Whether the counts are still to come. What ranks stocks by their size or by the money traded would be off without. */
export const areCountsDue = (symbols: readonly string[]) => waits && !areCounted(symbols);
let downloading = false;
const stockSymbols = async () => (await allSymbols()).map((s) => s.symbol);

/** The day the stored prices reached when they were last compared; undefined before that. */
let indexDay: string | null | undefined;

/** How many stocks lack that day; undefined where that isn't looked at. */
let lackIt: number | undefined;

/**
 * The day by which the app at home ranks: the one that most stocks have, or the session before while too many are still without it. So all are
 * ranked by the same one. While today trades it's as it was.
 */
function dayForAll(day: string, days: ReadonlyMap<string, string>, all: number): string {
  const due = dueSession(Date.now()), quiet = withoutDay(due), before = sessionBefore(day);
  if (day > due) return day;
  const lack = (of: string) => {
    const untraded = untradedOn(of);
    return [...days].filter(([symbol, last]) => last < of && !quiet.has(symbol) && !untraded.has(symbol)).length;
  }, now = lack(day), then = lack(before);
  const isEnough = covers(all - now, all) || !covers(all - then, all), found = isEnough ? day : before;
  lackIt = isEnough ? now : then;
  return found;
}

const isComplete = (symbols: string[]) => bulkStatus(symbols, false, lackIt ?? lackingLoaded()).complete;

/** Reads every stock's prices for it. Null while closes reach further than most stocks' days. */
async function lookForDay(catching = false) {
  lackIt = undefined;
  if (catching) return indexDay = null;
  const symbols = await stockSymbols(), days = await lastDays(symbols), day = commonDay(days.values());
  indexDay = day && waits ? dayForAll(day, days, symbols.length) : day;
  return indexDay;
}

/**
 * The S&P 500 up to the day the stored prices reach: later days would leave every stock without one.
 * Finding that day takes a while, so one stock's page uses the day found for the rankings.
 */
export async function storedIndex(look = true) {
  const { bars } = await history(INDEX);
  const day = look || indexDay === undefined ? await lookForDay() : indexDay;
  return day ? bars.filter((b) => b.time <= day) : bars;
}

let traded: { day: string; days: string[] } | null = null;

/**
 * The trading days up to the one the stored prices reach: the S&P 500's, and those on which most stocks have a
 * price. For hours Yahoo can lack the index's latest day, and the ratings of all stocks would slip back by one.
 */
export async function storedDays(index: readonly { time: string }[]): Promise<{ time: string }[]> {
  const day = indexDay;
  if (!day || index.at(-1)?.time === day) return [...index];
  // Reading them takes a moment, and a stock's page and each past day ask for them too.
  if (traded?.day !== day) traded = { day, days: tradedDays(await stockSymbols(), day) };
  const first = index[0]?.time ?? "";
  return [...new Set([...index.map((b) => b.time), ...traded.days.filter((d) => d > first)])].sort().map((time) => ({ time }));
}

/** After the closes of so many stocks, the most looked at, the table shows them, and doesn't wait for all. */
const SHOWN_EARLY = [200, 2000];

const rankSoon = () => void rank().catch(sayUnranked);

/** The very first download: the closes of all stocks, then their days one by one. */
async function fillFirst(stocks: readonly SymbolInfo[]) {
  const symbols = stocks.map((s) => s.symbol);
  // Those that came whole while the day still traded, before a stop on the way, have half of it: they get it whole at once, 20 to a request.
  await takeMissing(symbols).catch((error: unknown) => console.error("Couldn't get the latest day:", (error as Error).message));
  // What needs only closes is there for all stocks some minutes from the start, and also after a restart on the way.
  const got = await downloadCloses(likelyFirst(unsettled(symbols)), { progress: (done, of) => {
    coming("first", null, done, of);
    if (SHOWN_EARLY.includes(done)) rankSoon();
  } });
  console.log(`Closes of ${closesCount()} stocks${got === "stopped" ? ", and no more for now" : ""}.`);
  rankSoon();
  await downloadAll(wholeFirst(likelyFirst(symbols)), (symbol) => recentHistory(symbol, keptPrices(symbol), false), {
    progress: (done, of) => {
      coming("days", null, done, of);
      if (done % 500 === 0 || done === of) console.log(`Prices: ${done} of ${of} stocks.`);
      // It's long: let screens and reports fill as it goes.
      if (isStep(done) && done < of) rankSoon();
    },
    held: (error, until) => stopped(error, null, until),
  });
  // A second request a stock, so only once all have the first.
  rankSoon();
  await fillLost(likelyFirst(symbols), { progress: (_, done, of) => { coming("days", null, done, of); if (isStep(done) && done < of) rankSoon(); } });
}

/** Brings every stock's prices up to date, saying how far it is, and ranks by them where anything changed. False where that failed. */
async function refreshAll(): Promise<boolean> {
  if (downloading) return false;
  downloading = true;
  let isNew = true, isDone = true, from: string | null = null;
  try {
    // Without a connection there may be no list of stocks either.
    const stocks = await allSymbols(), symbols = stocks.map((s) => s.symbol);
    from = await storedDay(symbols);
    if (isFirst(symbols)) {
      ratings = null;
      await fillFirst(stocks);
      await takeMissing(symbols);
    } else {
      isNew = await catchUp(likelyFirst(symbols), { ready: rankSoon, held: (error, until) => stopped(error, from, until), progress: (step, done, of) => {
        coming(step === "closes" ? "behind" : "days", from, done, of);
        if (step === "closes" ? SHOWN_EARLY.includes(done) : isStep(done)) rankSoon();
      } });
    }
    if (!isFirst(symbols)) forgetCloses();
    arrived();
    const { loaded, noData, failed } = bulkStatus(symbols, false);
    if (isNew) console.log(`Prices for ${loaded} stocks; none for ${noData}; ${failed} failed.`);
  } catch (error) {
    console.error("Couldn't download prices:", (error as Error).message);
    isDone = false;
    again = Date.now() + AFTER_TROUBLE;
    stopped(error, from, again);
  } finally {
    downloading = false;
  }
  // The companies' figures come next, and need no ranking.
  if (isNew) await rank().catch(sayUnranked);
  return isDone;
}

/** Stocks and groups are ranked by what there was on the day all are ranked by, also where a stock has a later one. */
const upTo = (day: string | null, ranking: readonly Collector[]): readonly Collector[] => (!waits || !day ? ranking : [{
  add(symbol, bars) {
    const upToDay = (bars.at(-1)?.time ?? "") > day ? bars.filter((b) => b.time <= day) : bars;
    if (upToDay.length) for (const collector of ranking) collector.add(symbol, upToDay);
  },
}]);

/** Whether our ratings are by a day before the one that all should have by now. */
let isBehind = false;
const areOld = (report: RatingReport) => waits && !!report?.date && report.date < dueSession(Date.now());

const sayUnranked = (error: unknown) => console.error("Couldn't work out the ratings:", (error as Error).message);

let grades: Grades | null = null;
let fetchingCompanies = false;

/** How many rankings are being worked out or waiting to be, so that the screen keeps asking for them. */
let ranking = 0;
let lastRanking: Promise<void> = Promise.resolve();
let finished = 0;
/** Goes up with each ranking: what was worked out from the stored data before may be out of date. */
export const rankingsDone = () => finished;

/** Works out from what's stored all that needs every stock: ratings, groups, measures and reports. One at a time. */
export function rank(): Promise<void> {
  ranking++;
  const mine = lastRanking.then(rankStored).finally(() => { ranking--; finished++; });
  // The next one runs whether or not this one could.
  lastRanking = mine.catch(() => {});
  return mine;
}

async function readCompanies(symbols: string[]) {
  const companies = new Map<string, Company>();
  const pause = giveWay();
  for (const company of allCompanies(symbols)) {
    companies.set(company.symbol, company);
    await pause();
  }
  return companies;
}

async function rankStored() {
  // Prices as they were are better than no ratings; what wasn't put right is tried again next time.
  await repairStored().catch((error: unknown) => console.error("Couldn't put old prices right:", (error as Error).message));
  const stocks = await allSymbols();
  const symbols = stocks.map((s) => s.symbol);
  const companies = await readCompanies(symbols);
  // Whatever comes next, no ranking goes by a price from before the closing auction as the day's close.
  forgetEarly(Date.now());
  // The day before the current one is the base of today's change. Once closes reach it, days that end earlier are left out.
  const from = sessionBefore(currentSession(Date.now())), catching = hasCloses(from);
  // The company ratings are of the prices' day too, or the same figures would give others the next morning. They need
  // no prices, so a missing S&P 500 mustn't cost them.
  const day = await lookForDay(catching);
  const next: Grades | null = companyStatus(symbols, false).complete ? companyGrades(companies.values(), day ?? undefined, undefined, blankChecksOf(stocks, companies)) : null;
  grades = next;
  const index = await storedIndex(false).catch(async (error: unknown) => {
    // Nor the reports, which don't need it either.
    await buildReports(stocks);
    throw error;
  });
  const days = await storedDays(index), pause = giveWay();
  const reports = reportsBuilder(stocks), strength = strengthBuilder(days, await listed(companies.values())), others = priceParts();
  // During the first download only what needs no other stock's prices is right.
  const uncounted = areCountsDue(symbols), whole = { prices: !isFirst(symbols) && !uncounted, companies: next !== null };
  const groups = groupsBuilder(companies, days, receiptsOf(stocks)), measures = measuresBuilder(stocks, companies, index, undefined, whole);
  let left = 0;
  // Days that Yahoo has lost, whose hours are still to come. The build has them before it ranks.
  const sessions = lastSessions(from), lost = waits ? lostAmong(sessions) : [], never = withoutHours(), without = withoutDay(dueSession(Date.now()), Date.now());
  function aside(symbol: string, bars: Bar[]): boolean {
    if (!catching && !lost.length) return false;
    const last = bars.findLast((b) => !b.partial)?.time ?? "";
    // Of one that didn't trade, what it has is the newest there is.
    const isOld = catching && last < from && (!without.has(symbol) || [...knownCloses(symbol).keys()].some((day) => day > last));
    const lacking = isOld ? null : withKnownCloses(bars, sessions, knownCloses(symbol), lost.filter((day) => !never.has(`${symbol} ${day}`)));
    if (lacking) measures.add(symbol, lacking, knownRange(symbol));
    else if (isOld) measures.addOld(symbol, bars);
    else return false;
    left++;
    return true;
  }
  await readPrices(symbols, [reports, ...upTo(day, [strength, others, groups]), measures], aside);
  whole.prices &&= covers(symbols.length - left, symbols.length);
  // The other collectors go by whole days, and are left without.
  for (const { symbol, bars, firstTrade, ...range } of closesOnly(from)) {
    measures.addCloses(symbol, bars, firstTrade, range);
    await pause();
  }
  reports.finish();
  const prices = whole.prices && isComplete(symbols) ? strength.finish() : null;
  ratings = prices;
  isBehind = areOld(prices);
  if (whole.prices) groups.finish();
  if (next && prices && prices.date === days.at(-1)?.time) {
    next.strength = combine(currentGroups(), prices, next, others.parts);
    noteReady("ratings", prices.date);
  }
  measures.finish();
}

/** Then every company's figures; only new filings are fetched after the first time. */
async function refreshCompanies() {
  if (fetchingCompanies) return;
  fetchingCompanies = true;
  grades = null;
  try {
    const symbols = await stockSymbols();
    await downloadCompanies(symbols, {
      progress: (done, total) => {
        if (done % 500 === 0 || done === total) console.log(`Company figures: ${done} of ${total} stocks.`);
      },
    });
    const { loaded, noData, failed } = companyStatus(symbols, false);
    await rank();
    console.log(`Figures for ${loaded} companies; none for ${noData}; ${failed} failed.`);
  } catch (error) {
    console.error("Couldn't download company figures:", (error as Error).message);
  } finally {
    fetchingCompanies = false;
  }
}

function sayUnfilled(error: unknown): number {
  console.error("Couldn't fill in the first trading days:", (error as Error).message);
  return 0;
}

let refreshing = false;
/** Whether newer prices or figures may still come from the look that is under way. */
let looking = false;

/** Brings all data up to date. Our own downloads are only for what the published data lacks, or has too old. */
export async function refresh() {
  if (refreshing) return;
  refreshing = looking = true;
  try {
    // How many funds hold a stock says which prices to fetch first.
    const changed = [await updatePublished(), await updateOwners()].includes(true);
    if (await fillFirstTrades().catch(sayUnfilled)) await rank();
    // Prices first: their splits are needed for the earnings.
    const isOwn = !covered("prices"), isDone = isOwn && await refreshAll();
    if (!isOwn && changed) await rank();
    if (SEC && !covered("companies")) await refreshCompanies();
    looking = false;
    // Last, as it goes by the stocks' whole days. The first time it takes some minutes, and the published ratings stay until then.
    if (await downloadShareCounts(await allSymbols())) await rank();
    // Not after a refusal: the next look asks for the prices first.
    if (isDone && await settleVolumes(likelyFirst(await stockSymbols()), { some: rankSoon, between: takeAwaited })) await rank();
  } catch (error) {
    console.error("Couldn't bring the data up to date:", (error as Error).message);
  } finally {
    refreshing = looking = false;
  }
}

/** The published data alone, where it's new. */
async function takePublished() {
  if (await updatePublished()) await rank().catch(sayUnranked);
}

/** How often it's looked whether anything is missing. */
const HOUR = 3_600_000;
/** After a refusal, or without a connection. */
const AFTER_TROUBLE = 15 * 60_000;
/** While the evening's data may come any moment, it's asked for more often: one small request, where nothing is new. */
const AWAITED = 10 * 60_000;
/** When the next look is due; 0 while nothing was fetched yet. */
let again = 0;
/** When the published data was last asked for. */
let asked = 0;

/** The evening's published data, where it may come any moment and wasn't asked for just now. */
async function takeAwaited() {
  const now = Date.now();
  if (now < asked + AWAITED || !PUBLISHED || !isAwaited(publishedState()?.day ?? null, dueSession(now), now)) return;
  asked = now;
  await takePublished();
}

/** Looks now, every hour, some minutes after a session's close and once its prices are final. It goes by the clock, so a computer that slept looks as soon as it wakes. */
export function keepLooking() {
  let due = "";
  const look = () => {
    const now = Date.now(), session = dueSession(now), round = `${session} ${isFinal(session, now)}`;
    if (refreshing) return;
    if (now < again && round === due) {
      void takeAwaited();
      return;
    }
    asked = now;
    due = round;
    again = now + HOUR;
    void refresh();
  };
  look();
  setInterval(look, 60_000).unref();
}

export interface Rankings { prices: NonNullable<RatingReport>; grades: Grades }

/** The ratings worked out here; null until all of them are. What is published is made from these alone. */
export const ownRanks = (): Rankings | null => (ratings && grades?.strength ? { prices: ratings, grades } : null);

/** The published ratings, while our own aren't all worked out, or are behind and those aren't older. */
function standIns(): Ranks | null {
  const own = ownRanks();
  if (own && !isBehind) return null;
  const published = publishedRanks();
  return own && (published?.prices?.date ?? "") < own.prices.date! ? null : published;
}

/** The ratings as they stand; null where there are none. The published are used whole, never mixed with ours. */
export const ranks = (): Ranks => standIns() ?? { grades, prices: ratings };

export const priceStatus = async () => bulkStatus(await stockSymbols(), downloading, lackingLoaded());
export const figureStatus = async () => companyStatus(await stockSymbols(), fetchingCompanies);

export async function status() {
  return { arriving: arriving(), ...(await priceStatus()), lacking: lacking(), companies: await figureStatus(), ranking: ranking > 0, looking, lateSince: lateSince(), ratingsFrom: standIns()?.prices?.date ?? null };
}
