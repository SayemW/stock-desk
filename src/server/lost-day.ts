// Asking for what a day needs that Yahoo lists without a price (see shared/lost-day.ts).
import { unlessLimited, type politeClient } from "./fetch.ts";
import { newYork, sessionBefore } from "../shared/calendar.ts";
import { parseEntries, type MinutesAnswer } from "../shared/intraday.ts";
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

/** The close of `day`, which Yahoo names as the one before the day after. */
async function closeOn(client: Client, symbol: string, day: string): Promise<number | null> {
  await takeCloses(client, symbol).catch(unlessLimited(() => null));
  const known = before.get(symbol);
  if (known?.day === day) return known.close;
  // From the next midnight in New York, or some hours after it.
  const from = Date.parse(`${day}T05:00:00Z`) / 1000 + DAY;
  const answer = (await (await client(`${chartOf(symbol)}?period1=${from}&period2=${from + DAY}&interval=1d`)).json()) as ChartAnswer;
  return answer.chart.result?.[0]?.meta.chartPreviousClose ?? null;
}

const hoursOf = async (client: Client, symbol: string) => parseEntries((await (await client(`${chartOf(symbol)}?range=1mo&interval=60m`)).json()) as MinutesAnswer);

/** `find` gives the close of a day that isn't in `known`. */
async function byHours(client: Client, all: History, lost: readonly string[], find: (day: string) => Promise<number | null>, known: ReadonlyMap<string, number> = new Map()): Promise<Bar[]> {
  const hours = await hoursOf(client, all.symbol), closes = new Map(known);
  for (const { time } of fromHours(all, lost, hours, closes)) {
    const close = closes.get(time) ?? (await find(time));
    if (close) closes.set(time, close);
  }
  return fromHours(all, lost, hours, closes);
}

/** Those of the `lost` days that one stock's hours give, by one request, and one more for a close that isn't in `closes`. Where that one fails, all does: later it may be had. */
export const fromItsHours = (client: Client, all: History, lost: readonly string[], closes: ReadonlyMap<string, number>): Promise<Bar[]> =>
  byHours(client, all, lost, (day) => closeOn(client, all.symbol, day), closes);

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
  const made = await byHours(client, known, left, (day) => closeOn(client, all.symbol, day).catch(unlessLimited(() => null))).catch(unlessLimited(() => []));
  found[made.length === left.length ? "made" : "without"]++;
  return withDays(known, made);
}
