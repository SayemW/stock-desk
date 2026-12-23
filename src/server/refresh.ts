// Brings all stocks' data up to date, and works out from it what needs every stock.
import { combine, priceParts, type Grades } from "../shared/combined.ts";
import { companyGrades } from "./company-grades.ts";
import { strengthBuilder, type RatingReport } from "../shared/strength.ts";
import { SEC } from "./config.ts";
import { bulkStatus, download, keptPrices, storedDay, tradedDays } from "./bulk.ts";
import { listed } from "./company-shares.ts";
import { allCompanies, companyStatus, downloadCompanies } from "./companies.ts";
import { currentGroups, groupsBuilder, receiptsOf } from "./groups.ts";
import { measuresBuilder, type Ranks } from "./measures.ts";
import { isFirst, isStep, likelyFirst, minutesLeft, settled } from "./first-start.ts";
import { giveWay } from "./give-way.ts";
import { readPrices } from "./pass.ts";
import { updateOwners } from "./owners.ts";
import { fillFirstTrades } from "./first-trades.ts";
import { covered, lateSince, publishedRanks, publishedState, updatePublished } from "./published.ts";
import { closesCount, closesOnly, downloadCloses, forgetCloses, needsDays } from "./closes.ts";
import { buildReports, reportsBuilder } from "./reports.ts";
import { areCounted, downloadShareCounts } from "./share-counts.ts";
import { repairStored } from "./stored-repair.ts";
import { allSymbols } from "./symbols.ts";
import { history, recentHistory } from "./yahoo.ts";
import { onSameShares } from "../shared/closes.ts";
import { firstWords, type Filling } from "../shared/first-words.ts";
import type { Company } from "../shared/types.ts";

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

/**
 * The S&P 500 up to the day the stored prices reach: later days would leave every stock without one.
 * Finding that day reads every stock's prices, so one stock's page uses the day found for the rankings.
 */
export async function storedIndex(look = true) {
  const { bars } = await history(INDEX);
  if (look || indexDay === undefined) indexDay = await storedDay(await stockSymbols());
  const day = indexDay;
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

/** Brings every stock's recent prices up to date, saying how far it is, and ranks by them. */
async function refreshAll() {
  if (downloading) return;
  downloading = true;
  ratings = null;
  try {
    const stocks = await allSymbols();
    const symbols = stocks.map((s) => s.symbol);
    const before = settled(symbols);
    first = isFirst(symbols) ? { phase: "closes", since: Date.now(), done: 0, total: symbols.length - before, before } : null;
    if (first) {
      // What needs only closes is there for all stocks some minutes from the start, and also after a restart on the way.
      const got = await downloadCloses(likelyFirst(symbols), { progress: (done) => { if (SHOWN_EARLY.includes(done)) void rank().catch(sayUnranked); } });
      console.log(`Closes of ${closesCount()} stocks${got === "stopped" ? ", and no more for now" : ""}.`);
      Object.assign(first, { phase: "days", since: Date.now() });
      void rank().catch(sayUnranked);
    }
    const inOrder = likelyFirst(symbols), alone = first ? inOrder.filter(needsDays) : [];
    await download([...new Set([...alone, ...inOrder])], (symbol) => recentHistory(symbol, keptPrices(symbol)), {
      progress: (done, total) => {
        if (first) Object.assign(first, { done, total, before: symbols.length - total });
        if (done % 500 === 0 || done === total) console.log(`Prices: ${done} of ${total} stocks.`);
        // A first download is long: let screens and reports fill as it goes.
        if (first && isStep(done) && done < total) void rank().catch(sayUnranked);
        else if (done % 500 === 0 && done < total) void buildReports(stocks);
      },
    });
    if (first && !isFirst(symbols)) forgetCloses();
    const { loaded, noData, failed } = bulkStatus(symbols, false);
    console.log(`Prices for ${loaded} stocks; none for ${noData}; ${failed} failed.`);
  } catch (error) {
    console.error("Couldn't download prices:", (error as Error).message);
  } finally {
    downloading = false;
    first = null;
  }
  // The companies' figures come next, and need no ranking.
  await rank().catch(sayUnranked);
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
  // The company ratings need no prices, so a missing S&P 500 mustn't cost them.
  const next: Grades | null = companyStatus(symbols, false).complete ? companyGrades(companies.values()) : null;
  grades = next;
  const index = await storedIndex().catch(async (error: unknown) => {
    // Nor the reports, which don't need it either.
    await buildReports(stocks);
    throw error;
  });
  const days = await storedDays(index), pause = giveWay();
  const reports = reportsBuilder(stocks), strength = strengthBuilder(days, await listed(companies.values())), others = priceParts();
  // During the first download only what needs no other stock's prices is right.
  const uncounted = areCountsDue(symbols), whole = { prices: !isFirst(symbols) && !uncounted, companies: next !== null };
  const groups = groupsBuilder(companies, days, receiptsOf(stocks)), measures = measuresBuilder(stocks, companies, index, undefined, whole);
  await readPrices(symbols, [reports, strength, others, groups, measures]);
  // The other collectors go by whole days, and are left without.
  const figuresOf = covered("companies") ? publishedState()!.day : null;
  for (const { symbol, bars, firstTrade, at } of closesOnly()) {
    measures.addCloses(symbol, bars, { firstTrade, sameShares: onSameShares(figuresOf, at) });
    await pause();
  }
  reports.finish();
  const prices = !uncounted && bulkStatus(symbols, false).complete ? strength.finish() : null;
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

/** The published ratings, while our own aren't all worked out. */
const standIns = () => (ratings && grades?.strength ? null : publishedRanks());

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
  return { filling: far, ...(await priceStatus()), companies: await figureStatus(), ranking: ranking > 0, looking, lateSince: lateSince(), first: far && firstWords(far), ratingsFrom: standIns()?.prices?.date ?? null };
}
