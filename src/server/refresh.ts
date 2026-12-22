// Brings all stocks' data up to date, and works out from it what needs every stock.
import { combine, type Grades } from "../shared/combined.ts";
import { companyRatings } from "../shared/company-ratings.ts";
import { ratingReport, type RatingReport } from "../shared/ratings.ts";
import { allBars, bulkStatus, download, storedDay } from "./bulk.ts";
import { allCompanies, companyStatus, downloadCompanies } from "./companies.ts";
import { buildGroups, currentGroups } from "./groups.ts";
import { buildMeasures, type Ranks } from "./measures.ts";
import { covered, lateSince, publishedRanks, updatePublished } from "./published.ts";
import { buildReports } from "./reports.ts";
import { downloadShareCounts } from "./share-counts.ts";
import { allSymbols } from "./symbols.ts";
import { history, recentHistory } from "./yahoo.ts";

export const INDEX = "^GSPC";

let ratings: RatingReport = null;
let downloading = false;
const stockSymbols = async () => (await allSymbols()).map((s) => s.symbol);

/** The day the stored prices reached when they were last compared; undefined before that. */
let indexDay: string | null | undefined;

/**
 * The S&P 500 up to the day the stored prices reach: later days would leave every stock without one.
 * Finding that day reads every stock's prices, so one stock's page uses the day found for the rankings.
 */
export async function storedIndex(look = true) {
  const { bars } = await history(INDEX);
  if (look || indexDay === undefined) indexDay = storedDay(await stockSymbols());
  const day = indexDay;
  return day ? bars.filter((b) => b.time <= day) : bars;
}

/** Brings every stock's recent prices up to date, saying how far it is. */
async function refreshAll() {
  if (downloading) return;
  downloading = true;
  ratings = null;
  try {
    const stocks = await allSymbols();
    const symbols = stocks.map((s) => s.symbol);
    await download(symbols, recentHistory, {
      progress: (done, total) => {
        if (done % 500 === 0 || done === total) console.log(`Prices: ${done} of ${total} stocks.`);
        // A first download is long: let the reports fill as it goes.
        if (done % 500 === 0 && done < total) void buildReports(stocks);
      },
    });
    const { loaded, noData, failed, complete } = bulkStatus(symbols, false);
    // Before the ratings: those ask for the S&P 500, and a failure there must not cost the reports.
    await buildReports(stocks);
    const index = await storedIndex();
    ratings = complete ? ratingReport(allBars(symbols), index) : null;
    await buildMeasures(stocks, index);
    console.log(`Prices for ${loaded} stocks; none for ${noData}; ${failed} failed.`);
  } catch (error) {
    console.error("Couldn't download prices:", (error as Error).message);
  } finally {
    downloading = false;
  }
}

let grades: Grades | null = null;
let fetchingCompanies = false;

/** Set while rankings are being worked out, so that the screen keeps asking for them. */
let ranking = false;

/** Works out every ranking from what's stored: company ratings, relative strength, industry groups. */
export async function rank() {
  ranking = true;
  try {
    const stocks = await allSymbols();
    const symbols = stocks.map((s) => s.symbol);
    // The company ratings need no prices, so a missing S&P 500 mustn't cost them.
    const next: Grades | null = companyStatus(symbols, false).complete ? companyRatings(allCompanies(symbols)) : null;
    grades = next;
    const index = await storedIndex();
    const prices = bulkStatus(symbols, false).complete ? ratingReport(allBars(symbols), index) : null;
    ratings = prices;
    await buildGroups(symbols, index);
    if (next && prices && prices.date === index.at(-1)?.time) next.strength = combine(currentGroups(), prices, next);
    await buildMeasures(stocks, index);
  } finally {
    ranking = false;
  }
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

let refreshing = false;

/** Brings all data up to date. Our own downloads are only for what the published data lacks, or has too old. */
export async function refresh() {
  if (refreshing) return;
  refreshing = true;
  try {
    const changed = await updatePublished();
    const ownPrices = !covered("prices");
    // Prices first: their splits are needed for the earnings.
    if (ownPrices) await refreshAll();
    else if (changed) await buildReports(await allSymbols());
    if (!covered("companies")) await refreshCompanies();
    else if (changed || ownPrices) await rank();
    // Last, as it takes some minutes the first time, and the ratings hardly need it.
    if (await downloadShareCounts(await allSymbols())) await rank();
  } catch (error) {
    console.error("Couldn't bring the data up to date:", (error as Error).message);
  } finally {
    refreshing = false;
  }
}

/** The published ratings, while our own aren't all worked out. */
const standIns = () => (ratings && grades?.strength ? null : publishedRanks());

/** The ratings as they stand; null where there are none. The published are used whole, never mixed with ours. */
export const ranks = (): Ranks => standIns() ?? { grades, prices: ratings };

export const priceStatus = async () => bulkStatus(await stockSymbols(), downloading);
export const figureStatus = async () => companyStatus(await stockSymbols(), fetchingCompanies);

export async function status() {
  return { ...(await priceStatus()), companies: await figureStatus(), ranking, lateSince: lateSince(), ratingsFrom: standIns()?.prices?.date ?? null };
}
