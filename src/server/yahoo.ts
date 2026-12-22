// Daily prices, volume and splits.
import { createHash } from "node:crypto";
import { corrected, CORRECTIONS } from "./corrections.ts";
import { findSplit, foundSplits } from "./found-splits.ts";
import { cached } from "./db.ts";
import { HttpError, politeClient, unlessLimited } from "./fetch.ts";
import { repairSplits } from "../shared/split-repair.ts";
import type { Bar, History, Split } from "../shared/types.ts";

const get = politeClient(200);
// The bulk download has its own pace, so that it never holds up the stock being looked at.
// Yahoo refused everything for a while after about 2,000 stocks at eight a second.
const getInBulk = politeClient(400);
/** For anything else asked about all stocks: they share one pace. */
export const bulk = getInBulk;

interface ChartAnswer {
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

/** Yahoo writes BRK.B as BRK-B. */
export const yahooName = (symbol: string) => symbol.replace(".", "-");

async function fetchChart(client: typeof get, symbol: string, range: string): Promise<History> {
  const name = encodeURIComponent(yahooName(symbol));
  const url = `https://query1.finance.yahoo.com/v8/finance/chart/${name}?${range}&interval=1d&events=div%7Csplit`;
  return parseChart(symbol, (await (await client(url)).json()) as ChartAnswer);
}

/**
 * How prices are put right: raise the number when the rules change. A new correction changes it by
 * itself. Stored prices read another way are put right again (see stored-repair.ts).
 */
export const PRICE_READING = `1 ${createHash("sha256").update(JSON.stringify(CORRECTIONS)).digest("hex").slice(0, 8)}`;

/** With old prices on today's share count where Yahoo's own aren't. Doing it again changes nothing. */
export function repaired(raw: History): History {
  // What is known goes first, and the table before what was found: the repair leaves out days whose jump it can't explain.
  const all = corrected(raw, [...CORRECTIONS, ...foundSplits(raw.symbol)]);
  const { bars, splits } = repairSplits(all.bars, all.splits);
  return { ...all, bars, splits };
}

/** The close before `day` on that day's shares; null once Yahoo's latest day is another one, or has no prices. */
async function closeBefore(client: typeof get, symbol: string, day: string): Promise<number | null> {
  const url = `https://query1.finance.yahoo.com/v8/finance/chart/${encodeURIComponent(yahooName(symbol))}?range=1d&interval=1d`;
  const answer = (await (await client(url)).json()) as ChartAnswer;
  const [result] = answer.chart.result ?? [];
  // Without this, `parseChart` would say that the stock has no prices at all.
  if (!result?.timestamp) return null;
  return parseChart(symbol, answer).bars.at(-1)?.time === day ? result.meta.chartPreviousClose ?? null : null;
}

/** `repaired`; but before all days but the latest are left out, Yahoo is asked whether that one began with a split. */
async function looked(client: typeof get, raw: History): Promise<History> {
  const after = repaired(raw), day = raw.bars.at(-1)?.time;
  if (!day || raw.bars.length < 2 || after.bars[0]?.time !== day) return after;
  return await findSplit(raw, () => closeBefore(client, raw.symbol, day)) ? repaired(raw) : after;
}

/** Two years of sessions, which is as far back as anything over all stocks looks. */
export const KEPT = 505;

/** Two years of bars. Five are asked for, because older splits still matter to older earnings. */
export async function recentHistory(symbol: string): Promise<History> {
  const all = await looked(getInBulk, await fetchChart(getInBulk, symbol, "range=5y"));
  return { ...all, bars: all.bars.slice(-KEPT) };
}

/** What is kept of a stock's prices from one day to the next. */
export type Kept = Pick<History, "bars" | "splits" | "dividends">;

/** Fewer days in common than this can't show that the two are on the same share count. */
const COMMON = 5;

/**
 * The stored prices with the last month's put over their end. Null where that wouldn't be right, and
 * all of them have to be fetched: after a split, a spin-off or a correction, which change old prices.
 */
export function extendHistory(kept: Kept, month: History): History | null {
  const stored = new Map(kept.bars.map((b) => [b.time, b]));
  const common = month.bars.filter((b) => stored.has(b.time) && !stored.get(b.time)!.partial);
  const [first] = common;
  const known = new Set(kept.splits.map((s) => s.date));
  if (!first || !kept.dividends || common.length < COMMON || month.splits.some((s) => !known.has(s.date))) return null;
  // The oldest day in common has long settled, so any difference is an adjustment.
  if (Math.abs(first.close / stored.get(first.time)!.close - 1) > 1e-4) return null;
  const bars = [...kept.bars.filter((b) => b.time < first.time), ...month.bars.filter((b) => b.time >= first.time)];
  const paid = new Map([...kept.dividends, ...(month.dividends ?? [])].map((d) => [d.date, d]));
  return {
    ...month,
    bars: bars.slice(-KEPT),
    splits: kept.splits,
    dividends: [...paid.values()].sort((a, b) => a.date.localeCompare(b.date)),
  };
}

/** The same as `recentHistory`, fetching only the last month where the rest is stored and still right. */
export async function updatedHistory(symbol: string, kept: Kept | null): Promise<History> {
  const month = kept?.bars.length ? await fetchChart(getInBulk, symbol, "range=1mo").catch((error: unknown) => {
    if (error instanceof HttpError || !(error as Error).message.startsWith("No prices for")) throw error;
    // It hasn't traded for a month, which doesn't mean that it never did.
    return null;
  }) : null;
  const extended = month && extendHistory(kept!, month);
  // Also what was stored before prices were put right.
  return extended ? looked(getInBulk, extended) : recentHistory(symbol);
}

export function history(symbol: string): Promise<History> {
  // period1 is before 1970 so that old stocks start at their first trading day.
  return cached(`history:2:${symbol}`, 15 * 60_000, async () => {
    const raw = await fetchChart(get, symbol, "period1=-2208988800&period2=9999999999");
    // The chart shows even if the look for a split fails.
    return looked(get, raw).catch(unlessLimited(() => repaired(raw)));
  });
}
