// The app at home with forty made-up stocks in its store, and a Yahoo to ask for more of them.
import assert from "node:assert/strict";
import { barsOf, saveBars } from "../src/server/bulk.ts";
import { db } from "../src/server/db.ts";
import { HttpError } from "../src/server/fetch.ts";
import { PRICE_READING } from "../src/server/yahoo.ts";
import { closedAt, sessionBefore } from "../src/shared/calendar.ts";
import type { Bar, History } from "../src/shared/types.ts";

export const DUE = "2026-12-23", NOW = closedAt(DUE) + 3 * 3_600_000, DAYS = [DUE];
while (DAYS.length < 60) DAYS.unshift(sessionBefore(DAYS[0]!));
export const NAMES = Array.from({ length: 40 }, (_, i) => `C${i}`);
/** What Yahoo has: every day whole, unless a test changes it. */
export const yahoo = new Map<string, Bar[]>();
export const seen = {
  asked: [] as string[],
  /** How it answers for a stock by itself. */
  aloneFails: 404,
  /** What it has by the hour, also of a day that it has lost. */
  hourly: new Map<string, Bar[]>(),
};

export const history = (symbol: string, bars: Bar[]): History => ({ symbol, bars, splits: [], dividends: [], firstTradeDate: null, fetchedAt: "" });
export const at = (day: string) => closedAt(day) / 1000 - 3600;
export const seconds = { close: closedAt(DUE) / 1000 };

/** Two hours of each day for some stocks beside another, or their closes before a day. C5 didn't trade on the 21st, and C6 is never among them. */
export function beside(url: URL): Response {
  const names = url.searchParams.get("comparisons")!.split(","), by = url.searchParams, from = Number(by.get("period1"));
  seen.asked.push(`${from ? "before" : "hours"} ${names.join()}`);
  const timestamp = DAYS.slice(-20).flatMap((day) => [at(day) - 3600, at(day)]);
  const comparisons = names.filter((name) => name !== "C6").map((symbol) => {
    const all = seen.hourly.get(symbol)!, twice = (of: (b: Bar) => number) => all.slice(-20).flatMap((b) => (symbol === "C5" && b.time === "2026-12-21" ? [null, null] : [of(b), of(b)]));
    return { symbol, chartPreviousClose: from ? all.findLast((b) => at(b.time) < from)!.close + 0.01 : null, open: twice((b) => b.open), high: twice((b) => b.high), low: twice((b) => b.low), close: twice((b) => b.close) };
  });
  return Response.json({ chart: { result: [{ meta: {}, timestamp, comparisons }] } });
}

export async function client(url: string): Promise<Response> {
  if (url.includes("comparisons")) return beside(new URL(url));
  if (url.includes("/chart/")) {
    seen.asked.push(`alone ${new URL(url).pathname.split("/").at(-1)}`);
    throw new HttpError(seen.aloneFails, "none");
  }
  const query = new URL(url).searchParams, isShort = query.get("range") === "1d", symbols = query.get("symbols")!.split(",");
  seen.asked.push(`${isShort ? "latest" : "closes"} ${symbols.length}`);
  const result = symbols.map((symbol) => {
    const all = yahoo.get(symbol)!, bars = isShort ? all.slice(-1) : all, last = all.at(-1)!;
    return { symbol, response: [{ timestamp: bars.map((b) => at(b.time)), indicators: { quote: [{ close: bars.map((b) => b.close) }] }, meta: {
      chartPreviousClose: all.at(-2)!.close, regularMarketDayHigh: last.high, regularMarketDayLow: last.low, regularMarketVolume: last.volume,
      firstTradeDate: at("1990-01-02"), regularMarketTime: seconds.close, currentTradingPeriod: { regular: { end: seconds.close } } } }] };
  });
  return Response.json({ spark: { result } });
}
export const single = (kind: string, days: number) => async (symbol: string) => {
  seen.asked.push(`${kind} ${symbol}`);
  // As the real ones do, with what was stored of a day that Yahoo has lost.
  const given = yahoo.get(symbol)!.slice(-days), had = new Set(given.map((b) => b.time));
  return history(symbol, [...barsOf(symbol).filter((b) => b.time <= given.at(-1)!.time && !had.has(b.time)), ...given].sort((a, b) => a.time.localeCompare(b.time)));
};
export const steps = { client, whole: single("whole", 60), month: single("month", 20), now: NOW };
export const count = (kind: string) => seen.asked.filter((a) => a.startsWith(kind)).length;

/** Stored up to `day`, fetched that evening, and each stock whole a day apart so that the round is even. */
export function store(day: string) {
  for (const symbol of NAMES) {
    db.prepare("INSERT OR REPLACE INTO prices (symbol, outcome, bars, fetched_at, splits, dividends, reading) VALUES (?, 'ok', '[]', 1, '[]', '[]', ?)").run(symbol, PRICE_READING);
    saveBars(symbol, yahoo.get(symbol)!.filter((b) => b.time <= day));
    db.prepare("UPDATE prices SET fetched_at = ? WHERE symbol = ?").run(closedAt(day) + 2 * 3_600_000, symbol);
  }
}

/** Everything as it is before each test. */
export function anew() {
  seen.asked = [];
  seen.aloneFails = 404;
  db.exec("DELETE FROM closes; DELETE FROM fetched; DELETE FROM prices; DELETE FROM without_hours; DELETE FROM untraded");
  NAMES.forEach((symbol, n) => yahoo.set(symbol, DAYS.map((time, i) => ({ time, open: 50 + n, high: 52 + n + i / 10, low: 49 + n, close: 50 + n + i / 10, volume: 1000 + i }))));
  seen.hourly = new Map(yahoo);
}
/** Its next dividend is about due. */
export const payer = (symbol: string) => db.prepare("UPDATE prices SET dividends = ? WHERE symbol = ?").run(JSON.stringify(["2026-03-24", "2026-06-23", "2026-09-22"].map((date) => ({ date, amount: 1 }))), symbol);
export const isRight = (symbol: string) => assert.deepEqual(barsOf(symbol).map((b) => [b.time, b.close, b.volume]), yahoo.get(symbol)!.map((b) => [b.time, b.close, b.volume]), symbol);

/** Yahoo in the night: the answers for one stock leave the newest day out, and `still` last traded the day before. */
export const atNight = (still: readonly string[], heads = true) => {
  const without = (symbol: string) => yahoo.get(symbol)!.slice(0, -1);
  const one = (kind: string) => async (symbol: string) => { seen.asked.push(`${kind} ${symbol}`); return history(symbol, without(symbol)); };
  const short = async (url: string) => {
    const answer = (await (await client(url)).json()) as { spark: { result: { symbol: string; response: { timestamp?: number[]; meta: Record<string, number> }[] }[] } };
    for (const { symbol, response: [entry] } of answer.spark.result) {
      if (!heads) Object.assign(entry!, { timestamp: undefined, meta: {} });
      else if (still.includes(symbol)) Object.assign(entry!, { timestamp: undefined, meta: { ...entry!.meta, regularMarketTime: at("2026-12-22") } });
    }
    return Response.json(answer);
  };
  return { client: short, whole: one("whole"), month: one("month") };
};

export const lastDays = (symbols: readonly string[]) => [...new Set(symbols.map((s) => barsOf(s).at(-1)!.time))];

export const past = (minutes: number) => closedAt(DUE) + minutes * 60_000;
