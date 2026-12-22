// Daily prices, volume and splits.
import { cached } from "./db.ts";
import { politeClient } from "./fetch.ts";
import type { Bar, History, Split } from "../shared/types.ts";

const get = politeClient(200);
// The bulk download has its own pace, so that it never holds up the stock being looked at.
// Yahoo refused everything for a while after about 2,000 stocks at eight a second.
const getInBulk = politeClient(400);

interface ChartAnswer {
  chart: {
    result?: {
      meta: {
        exchangeTimezoneName: string;
        firstTradeDate?: number | null;
        /** Today's session, or the last one, in seconds. */
        currentTradingPeriod?: { regular?: { end: number } };
      };
      timestamp?: number[];
      events?: {
        splits?: Record<string, { date: number; numerator: number; denominator: number }>;
        dividends?: Record<string, { date: number; amount: number }>;
      };
      indicators: { quote: Record<"open" | "high" | "low" | "close" | "volume", (number | null)[]>[] };
    }[];
  };
}

/**
 * Yahoo also lists spin-offs as splits, as ratios like 1253:1000, though the share count stays.
 * Real splits reduce to small numbers: 4:1, 3:2, 21:20, 1:8.
 */
function isShareSplit(numerator: number, denominator: number): boolean {
  let a = numerator, b = denominator;
  while (b > 1e-6) [a, b] = [b, a % b];
  return Math.min(numerator, denominator) / a <= 20 + 1e-6;
}

export function parseChart(symbol: string, answer: ChartAnswer, now = Date.now()): History {
  const result = answer.chart.result?.[0];
  if (!result?.timestamp) throw new Error(`No prices for ${symbol}`);
  const format = new Intl.DateTimeFormat("en-CA", { timeZone: result.meta.exchangeTimezoneName });
  const day = (seconds: number) => format.format(seconds * 1000);
  const quote = result.indicators.quote[0]!;
  const bars = new Map<string, Bar>();
  result.timestamp.forEach((t, i) => {
    const open = quote.open[i], high = quote.high[i], low = quote.low[i], close = quote.close[i];
    if (open == null || high == null || low == null || close == null) return;
    const round = (x: number) => Math.round(x * 10_000) / 10_000;
    const time = day(t);
    bars.set(time, {
      time, open: round(open), high: round(high), low: round(low), close: round(close), volume: quote.volume[i] ?? 0,
    });
  });
  const end = result.meta.currentTradingPeriod?.regular?.end;
  if (end && now < end * 1000) {
    const today = bars.get(day(end));
    if (today) today.partial = true;
  }
  const splits: Split[] = Object.values(result.events?.splits ?? {})
    .filter((s) => isShareSplit(s.numerator, s.denominator))
    .map((s) => ({ date: day(s.date), ratio: s.numerator / s.denominator }))
    .sort((a, b) => a.date.localeCompare(b.date));
  const dividends = Object.values(result.events?.dividends ?? {})
    .map((d) => ({ date: day(d.date), amount: d.amount }))
    .sort((a, b) => a.date.localeCompare(b.date));
  return {
    symbol,
    dividends,
    bars: [...bars.values()],
    splits,
    firstTradeDate: result.meta.firstTradeDate != null ? day(result.meta.firstTradeDate) : null,
    fetchedAt: new Date().toISOString(),
  };
}

/** Yahoo writes BRK.B as BRK-B. */
export const yahooName = (symbol: string) => symbol.replace(".", "-");

async function fetchChart(client: typeof get, symbol: string, range: string): Promise<History> {
  const name = encodeURIComponent(yahooName(symbol));
  const url = `https://query1.finance.yahoo.com/v8/finance/chart/${name}?${range}&interval=1d&events=div%7Csplit`;
  return parseChart(symbol, (await (await client(url)).json()) as ChartAnswer);
}

/** Two years of bars. Five are asked for, because older splits still matter to older earnings. */
export async function recentHistory(symbol: string): Promise<History> {
  const all = await fetchChart(getInBulk, symbol, "range=5y");
  return { ...all, bars: all.bars.slice(-505) };
}

export function history(symbol: string): Promise<History> {
  // period1 is before 1970 so that old stocks start at their first trading day.
  return cached(`history:${symbol}`, 15 * 60_000, () => fetchChart(get, symbol, "period1=-2208988800&period2=9999999999"));
}
