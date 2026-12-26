// Prices of right now, from Yahoo, for the check of the alerts.
import { knownFrom, type Known, type Minute } from "../shared/alert-check.ts";
import { newYork } from "../shared/calendar.ts";
import { onGrid, parseEntries, type MinutesAnswer } from "../shared/intraday.ts";
import { readSpark, sparkUrl, yahooName, type SparkAnswer, type SparkDay } from "../shared/spark.ts";
import { repairSplits } from "../shared/split-repair.ts";
import { parseChart, type ChartAnswer } from "../shared/yahoo-chart.ts";

class NoAnswer extends Error {
  readonly status: number;
  constructor(status: number) {
    super(`Yahoo answered ${status}`);
    this.status = status;
  }
}

async function ask<T>(url: string): Promise<T> {
  const response = await fetch(url, { headers: { "user-agent": "stock-desk/0.1" }, signal: AbortSignal.timeout(10_000) });
  if (!response.ok) throw new NoAnswer(response.status);
  return response.json() as Promise<T>;
}

/** The day so far of at most 20 stocks. */
export async function days(symbols: string[]): Promise<Map<string, SparkDay>> {
  const found = readSpark(await ask<SparkAnswer>(sparkUrl(symbols.map(yahooName), Date.now())));
  return new Map(symbols.flatMap((symbol) => {
    const day = found.get(yahooName(symbol));
    return day ? [[symbol, day] as const] : [];
  }));
}

/** What two years of days say of one that no night has, such as an ETF; null where Yahoo has nothing of it. */
export async function daysBefore(symbol: string, now = Date.now()): Promise<Known | null> {
  const url = `https://query1.finance.yahoo.com/v8/finance/chart/${encodeURIComponent(yahooName(symbol))}?range=2y&interval=1d&events=split`;
  const answer = await ask<ChartAnswer>(url).catch((error: unknown) => {
    if (error instanceof NoAnswer && error.status === 404) return null;
    throw error;
  });
  if (!answer) return null;
  const all = parseChart(symbol, answer, now), { bars, splits } = repairSplits(all.bars, all.splits);
  return knownFrom(bars, splits, newYork(now).day);
}

/** Today's minutes of one stock. */
export async function minutes(symbol: string): Promise<Minute[]> {
  const url = `https://query1.finance.yahoo.com/v8/finance/chart/${encodeURIComponent(yahooName(symbol))}?range=1d&interval=1m&includePrePost=false`;
  return onGrid(parseEntries(await ask<MinutesAnswer>(url)), 1);
}
