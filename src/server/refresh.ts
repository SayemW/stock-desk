// Brings all stocks' data up to date, and works out from it what needs every stock.
import { combine, priceParts, type Grades } from "../shared/combined.ts";
import { companyGrades } from "./company-grades.ts";
import { strengthBuilder, type RatingReport } from "../shared/strength.ts";
import { PUBLISHED, SEC } from "./config.ts";
import { bulkStatus, covers, keptPrices, storedDay, tradedDays } from "./bulk.ts";
import { listed } from "./company-shares.ts";
import { allCompanies, companyStatus, downloadCompanies } from "./companies.ts";
import { currentGroups, groupsBuilder, receiptsOf } from "./groups.ts";
import { measuresBuilder, type Ranks } from "./measures.ts";
import { isFirst, isStep, likelyFirst, minutesLeft, settled, unsettled } from "./first-start.ts";
import { giveWay } from "./give-way.ts";
import { arrived, arriving, coming, stopped } from "./arriving.ts";
import { catchUp, downloadAll, dueSession, fillLost, lostAmong, withoutHours } from "./catch-up.ts";
import { readPrices } from "./pass.ts";
import { updateOwners } from "./owners.ts";
import { fillFirstTrades } from "./first-trades.ts";
import { covered, lateSince, publishedRanks, publishedState, updatePublished } from "./published.ts";
import { closesCount, closesOnly, downloadCloses, forgetCloses, hasCloses, knownCloses, knownRange, wholeFirst } from "./closes.ts";
import { buildReports, reportsBuilder } from "./reports.ts";
import { areCounted, downloadShareCounts } from "./share-counts.ts";
import { repairStored } from "./stored-repair.ts";
import { allSymbols } from "./symbols.ts";
import { history, recentHistory } from "./yahoo.ts";
import { sessionBefore } from "../shared/calendar.ts";
import { isAwaited } from "../shared/due.ts";
import { currentSession, lastSessions, withKnownCloses } from "../shared/catch-up.ts";
import { firstWords, type Filling } from "../shared/first-words.ts";
import type { Bar, Company, SymbolInfo } from "../shared/types.ts";

export const INDEX = "^GSPC";

let ratings: RatingReport = null;
let waits = false;
/** For the app, which fetches the counts last. The daily build has them before it ranks, and goes on without where Yahoo refuses. */
export const waitForCounts = () => { waits = true; };
/** Whether the counts are still to come. What ranks stocks by their size or by the money traded would be off without. */
export const areCountsDue = (symbols: readonly string[]) => waits && !areCounted(symbols);
let downloading = false;
/** How far the first download of all prices is, and since when; null during any other. */
let first: { phase: Filling["phase"]; since: number; done: number; total: number; before: number } | null = null;
const stockSymbols = async () => (await allSymbols()).map((s) => s.symbol);

/** The day the stored prices reached when they were last compared; undefined before that. */
let indexDay: string | null | undefined;

/** Reads every stock's prices for it. Null while closes reach further than most stocks' days. */
async function lookForDay(catching = false) {
  indexDay = catching ? null : await storedDay(await stockSymbols());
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
  const symbols = stocks.map((s) => s.symbol), before = settled(symbols), total = symbols.length - before;
  first = { phase: "closes", since: Date.now(), done: 0, total, before };
  // What needs only closes is there for all stocks some minutes from the start, and also after a restart on the way.
  const got = await downloadCloses(likelyFirst(unsettled(symbols)), { progress: (done, of) => {
    coming("first", null, done, of);
    if (SHOWN_EARLY.includes(done)) rankSoon();
  } });
  console.log(`Closes of ${closesCount()} stocks${got === "stopped" ? ", and no more for now" : ""}.`);
  Object.assign(first, { phase: "days", since: Date.now() });
  rankSoon();
  await downloadAll(wholeFirst(likelyFirst(symbols)), (symbol) => recentHistory(symbol, keptPrices(symbol), false), {
    progress: (done, of) => {
      Object.assign(first!, { done, total: of, before: symbols.length - of });
      coming("days", null, done, of);
      if (done % 500 === 0 || done === of) console.log(`Prices: ${done} of ${of} stocks.`);
      // It's long: let screens and reports fill as it goes.
      if (isStep(done) && done < of) rankSoon();
    },
  });
  // A second request a stock, so only once all have the first.
  rankSoon();
  await fillLost(likelyFirst(symbols), { progress: (_, done, of) => { coming("days", null, done, of); if (isStep(done) && done < of) rankSoon(); } });
}

/** Brings every stock's prices up to date, saying how far it is, and ranks by them where anything changed. */
async function refreshAll() {
  if (downloading) return;
  downloading = true;
  let isNew = true, from: string | null = null;
  try {
    // Without a connection there may be no list of stocks either.
    const stocks = await allSymbols(), symbols = stocks.map((s) => s.symbol);
    from = await storedDay(symbols);
    if (isFirst(symbols)) {
      ratings = null;
      await fillFirst(stocks);
    } else {
      isNew = await catchUp(likelyFirst(symbols), { ready: rankSoon, progress: (step, done, of) => {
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
    again = Date.now() + AFTER_TROUBLE;
    stopped(error, from, again);
  } finally {
    downloading = false;
    first = null;
  }
  // The companies' figures come next, and need no ranking.
  if (isNew) await rank().catch(sayUnranked);
}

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
  // The day before the current one is the base of today's change. Once closes reach it, days that end earlier are left out.
  const from = sessionBefore(currentSession(Date.now())), catching = hasCloses(from);
  // The company ratings are of the prices' day too, or the same figures would give others the next morning. They need
  // no prices, so a missing S&P 500 mustn't cost them.
  const day = await lookForDay(catching);
  const next: Grades | null = companyStatus(symbols, false).complete ? companyGrades(companies.values(), day ?? undefined) : null;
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
  const sessions = lastSessions(from), lost = waits ? lostAmong(sessions) : [], never = withoutHours();
  function aside(symbol: string, bars: Bar[]): boolean {
    if (!catching && !lost.length) return false;
    const isOld = catching && (bars.findLast((b) => !b.partial)?.time ?? "") < from;
    const lacking = isOld ? null : withKnownCloses(bars, sessions, knownCloses(symbol), lost.filter((day) => !never.has(`${symbol} ${day}`)));
    if (lacking) measures.add(symbol, lacking, knownRange(symbol));
    else if (isOld) measures.addOld(symbol, bars);
    else return false;
    left++;
    return true;
  }
  await readPrices(symbols, [reports, strength, others, groups, measures], aside);
  whole.prices &&= covers(symbols.length - left, symbols.length);
  // The other collectors go by whole days, and are left without.
  for (const { symbol, bars, firstTrade, ...range } of closesOnly(from)) {
    measures.addCloses(symbol, bars, firstTrade, range);
    await pause();
  }
  reports.finish();
  const prices = whole.prices && bulkStatus(symbols, false).complete ? strength.finish() : null;
  ratings = prices;
  if (whole.prices) groups.finish();
  if (next && prices && prices.date === days.at(-1)?.time) next.strength = combine(currentGroups(), prices, next, others.parts);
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
    if (!covered("prices")) await refreshAll();
    else if (changed) await rank();
    if (SEC && !covered("companies")) await refreshCompanies();
    looking = false;
    // Last, as it goes by the stocks' whole days. The first time it takes some minutes, and the published ratings stay until then.
    if (await downloadShareCounts(await allSymbols())) await rank();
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

/** Looks now, every hour, and once a session's prices are final. It goes by the clock, so a computer that slept looks as soon as it wakes. */
export function keepLooking() {
  let due = "", asked = 0;
  const look = () => {
    const now = Date.now(), session = dueSession(now);
    if (refreshing) return;
    if (now < again && session === due) {
      if (now < asked + AWAITED || !PUBLISHED || !isAwaited(publishedState()?.day ?? null, session, now)) return;
      asked = now;
      void takePublished();
      return;
    }
    asked = now;
    due = session;
    again = now + HOUR;
    void refresh();
  };
  look();
  setInterval(look, 60_000).unref();
}

export interface Rankings { prices: NonNullable<RatingReport>; grades: Grades }

/** The ratings worked out here; null until all of them are. What is published is made from these alone. */
export const ownRanks = (): Rankings | null => (ratings && grades?.strength ? { prices: ratings, grades } : null);

/** The published ratings, while our own aren't all worked out. */
const standIns = () => (ownRanks() ? null : publishedRanks());

/** The ratings as they stand; null where there are none. The published are used whole, never mixed with ours. */
export const ranks = (): Ranks => standIns() ?? { grades, prices: ratings };

export const priceStatus = async () => bulkStatus(await stockSymbols(), downloading);
export const figureStatus = async () => companyStatus(await stockSymbols(), fetchingCompanies);

/** How far the first download is: stocks with at least their closes, those with whole days or none to give, and how long the rest takes. */
const filling = (): Filling | null => first && {
  phase: first.phase,
  closes: first.before + first.done + closesCount(), days: first.before + first.done, of: first.before + first.total,
  minutes: minutesLeft(first.done, first.total, Date.now() - first.since),
};

export async function status() {
  const far = filling();
  return { arriving: arriving(), filling: far, ...(await priceStatus()), companies: await figureStatus(), ranking: ranking > 0, looking, lateSince: lateSince(), first: far && firstWords(far), ratingsFrom: standIns()?.prices?.date ?? null };
}
