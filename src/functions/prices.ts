// Prices of right now, from Yahoo, for the check of the alerts.
import type { Minute } from "../shared/alert-check.ts";
import { onGrid, parseEntries, type MinutesAnswer } from "../shared/intraday.ts";
import { readSpark, sparkUrl, yahooName, type SparkAnswer, type SparkDay } from "../shared/spark.ts";

async function ask<T>(url: string): Promise<T> {
  const response = await fetch(url, { headers: { "user-agent": "stock-desk/0.1" }, signal: AbortSignal.timeout(10_000) });
  if (!response.ok) throw new Error(`Yahoo answered ${response.status}`);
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

/** Today's minutes of one stock. */
export async function minutes(symbol: string): Promise<Minute[]> {
  const url = `https://query1.finance.yahoo.com/v8/finance/chart/${encodeURIComponent(yahooName(symbol))}?range=1d&interval=1m&includePrePost=false`;
  return onGrid(parseEntries(await ask<MinutesAnswer>(url)), 1);
}
