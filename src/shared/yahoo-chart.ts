// Reads Yahoo's answer about daily prices: on the server, and in the page where a function only hands it on.
import type { Bar, History, Split } from "./types.ts";

/** Yahoo's answer about daily prices. */
export interface ChartAnswer {
  chart: {
    result?: {
      meta: {
        exchangeTimezoneName: string;
        firstTradeDate?: number | null;
        /** The close before the first day asked for; right only where that is the latest day. */
        chartPreviousClose?: number | null;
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
