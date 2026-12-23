// Asking for what a day needs that Yahoo lists without a price (see shared/lost-day.ts).
import { HttpError, Limited, unlessLimited, type politeClient } from "./fetch.ts";
import { besideUrl, readBeside, type BesideAnswer } from "../shared/beside.ts";
import { newYork, sessionBefore } from "../shared/calendar.ts";
import { parseEntries, type IntradayBar, type MinutesAnswer } from "../shared/intraday.ts";
import { BY_HOURS, fromHours, lostDays, storedDays, withDays } from "../shared/lost-day.ts";
import { readSpark, SPARK_MOST, sparkUrl, yahooName, type SparkAnswer } from "../shared/spark.ts";
import type { Bar, History } from "../shared/types.ts";
import type { ChartAnswer } from "../shared/yahoo-chart.ts";

type Client = ReturnType<typeof politeClient>;

const DAY = 86_400;
const chartOf = (symbol: string) => `https://query1.finance.yahoo.com/v8/finance/chart/${encodeURIComponent(yahooName(symbol))}`;

/** The stocks of the download under way, in its order. */
let together: readonly string[] = [];
/** The close before each one's latest day, and of which session it is; null where Yahoo didn't say. */
const before = new Map<string, { day: string; close: number } | null>();

/** How many stocks of the download had a lost day stored, put together, or go without one. */
const found = { stored: 0, made: 0, without: 0 };

/** Told by a download which stocks it goes through, so that their closes come 20 to a request and not one by one. */
export function lookTogether(symbols: readonly string[]) {
  together = symbols;
  before.clear();
  Object.assign(found, { stored: 0, made: 0, without: 0 });
}

/** For the log at the end of it. */
export function sayLost() {
  const { stored, made, without } = found;
  if (stored + made + without) console.log(`Days that Yahoo lists without a price: kept as stored for ${stored} stocks, put together from their hours for ${made}, missing for ${without}`);
}

/** The close before the latest day of this stock and the next ones of the download. */
async function takeCloses(client: Client, symbol: string): Promise<void> {
  const from = together.indexOf(symbol);
  if (from < 0 || before.has(symbol)) return;
  const some = together.slice(from, from + SPARK_MOST);
  for (const one of some) before.set(one, null);
  const days = readSpark((await (await client(sparkUrl(some.map(yahooName), Date.now()))).json()) as SparkAnswer);
  for (const one of some) {
    const day = days.get(yahooName(one));
    if (day?.previousClose) before.set(one, { day: sessionBefore(newYork(day.at).day), close: day.previousClose });
  }
}

/** Asks for the day after `day`, from the next midnight in New York or some hours after it: that answer names the close before. */
function dayAfter(day: string): string {
  const from = Date.parse(`${day}T05:00:00Z`) / 1000 + DAY;
  return `period1=${from}&period2=${from + DAY}&interval=1d`;
}

/** The close of `day`, which Yahoo names as the one before the day after. */
async function closeOn(client: Client, symbol: string, day: string): Promise<number | null> {
  await takeCloses(client, symbol).catch(unlessLimited(() => null));
  const known = before.get(symbol);
  if (known?.day === day) return known.close;
  const answer = (await (await client(`${chartOf(symbol)}?${dayAfter(day)}`)).json()) as ChartAnswer;
  return answer.chart.result?.[0]?.meta.chartPreviousClose ?? null;
}

const HOURS = "range=1mo&interval=60m";
const hoursOf = async (client: Client, symbol: string) => parseEntries((await (await client(`${chartOf(symbol)}?${HOURS}`)).json()) as MinutesAnswer);

async function byHours(client: Client, all: History, lost: readonly string[]): Promise<Bar[]> {
  const hours = await hoursOf(client, all.symbol), closes = new Map<string, number>();
  for (const { time } of fromHours(all, lost, hours, closes)) {
    const close = await closeOn(client, all.symbol, time).catch(unlessLimited(() => null));
    if (close) closes.set(time, close);
  }
  return fromHours(all, lost, hours, closes);
}

/** A stock with lost days to fill in, and the closes of it that are known. */
export interface Lacking { symbol: string; missing: readonly string[]; closes: ReadonlyMap<string, number> }

const asked = async (client: Client, some: readonly Lacking[], query: string) => readBeside((await (await client(besideUrl(some.map((s) => yahooName(s.symbol)), query))).json()) as BesideAnswer);

/** What one stock is asked for by itself. A refusal ends all; any other failure is its own matter, and undefined says so. */
const alone = <T>(asking: Promise<T>): Promise<T | undefined> => asking.catch((error: unknown) => {
  if (error instanceof Limited || (error instanceof HttpError && error.status === 429)) throw error;
  return undefined;
});

/** Its hours by itself; none where Yahoo doesn't have it. */
const itsHours = (client: Client, symbol: string) => alone(hoursOf(client, symbol).catch((error: unknown) => {
  if (error instanceof HttpError && error.status === 404) return [];
  throw error;
}));

type Hours = Map<string, { hours: IntradayBar[]; closes: Map<string, number> }>;

/** Puts the closes of `day` into `found`, where they aren't known and the hours have that day. A stock whose close can't be asked for leaves it. */
async function closesOf(client: Client, some: readonly Lacking[], day: string, found: Hours): Promise<void> {
  const without = some.filter(({ symbol, missing }) => {
    const its = found.get(symbol);
    return its && missing.includes(day) && !its.closes.has(day) && its.hours.some((h) => newYork(h.at * 1000).day === day);
  });
  if (!without.length) return;
  const next = await asked(client, without, dayAfter(day));
  for (const { symbol } of without) {
    const close = next.get(yahooName(symbol))?.before ?? (await alone(closeOn(client, symbol, day)));
    if (close) found.get(symbol)!.closes.set(day, close);
    else if (close === undefined) found.delete(symbol);
  }
}

/**
 * The hours of up to five stocks and their closes on the days they lack, by one request, and one more for each day of
 * which a close isn't known. A stock of which nothing is among the answers is asked for by itself; where that fails it's
 * left out, and may be asked for again. Where a request for all fails, so does this.
 */
export async function hoursOfSome(client: Client, some: readonly Lacking[]): Promise<Hours> {
  const beside = await asked(client, some, HOURS), found: Hours = new Map();
  for (const { symbol, closes } of some) {
    const together = beside.get(yahooName(symbol))?.entries, hours = together?.length ? together : await itsHours(client, symbol);
    if (hours) found.set(symbol, { hours, closes: new Map(closes) });
  }
  for (const day of new Set(some.flatMap((s) => s.missing))) await closesOf(client, some, day, found);
  return found;
}

/** `all` with the days that `answer` lists without a price: as they were stored, or else the latest ones put together from their hours; without `hours` that is left for later. */
export async function withLostDays(client: Client, answer: ChartAnswer, all: History, { stored = [], hours = true }: { stored?: readonly Bar[]; hours?: boolean } = {}): Promise<History> {
  const lost = lostDays(answer, all);
  if (!lost.length) return all;
  const known = withDays(all, storedDays(all, lost, stored)), had = new Set(known.bars.map((b) => b.time)), left = lostDays(answer, all, BY_HOURS).filter((day) => !had.has(day));
  if (!left.length) {
    if (known !== all) found.stored++;
    return known;
  }
  if (!hours) return known;
  // The rest of its prices count without the day, too.
  const made = await byHours(client, known, left).catch(unlessLimited(() => []));
  found[made.length === left.length ? "made" : "without"]++;
  return withDays(known, made);
}
