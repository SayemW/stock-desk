// Prices as they move: a few Yahoo requests a minute for the stocks on the screen, shared by every tab.
import { newYork } from "../shared/calendar.ts";
import { MOST_LIVE, phaseAt, type LiveAnswer, type LiveQuote, type Today } from "../shared/live.ts";
import { percentChange } from "../shared/series.ts";
import { HttpError } from "./fetch.ts";
import { HOST, stale, yahooNow, type Patient } from "./patient.ts";
import { parseChart, yahooName } from "./yahoo.ts";

/** Yahoo refuses more than this in one request. */
const BATCH = 20;

type SparkAnswer = Record<string, { timestamp?: number[]; close?: (number | null)[]; chartPreviousClose?: number | null } | undefined>;

export type DayAnswer = Parameters<typeof parseChart>[1] & { chart: { result?: { meta: { chartPreviousClose?: number | null } }[] } };

/** The latest price of each symbol that Yahoo has one for. */
export function parseSpark(symbols: string[], answer: SparkAnswer): Map<string, LiveQuote> {
  const quotes = new Map<string, LiveQuote>();
  for (const symbol of symbols) {
    const found = answer[yahooName(symbol)];
    const price = found?.close?.at(-1);
    const seconds = found?.timestamp?.at(-1);
    if (price == null || seconds == null) continue;
    const before = found?.chartPreviousClose;
    quotes.set(symbol, { price, change: before ? percentChange(price, before) : null, at: seconds * 1000 });
  }
  return quotes;
}

/** What was asked for, checked: the page sends this, but anything on this computer could. */
export function readRequest(body: unknown): { symbols: string[]; open: string | null } {
  const { symbols, open } = (body ?? {}) as { symbols?: unknown; open?: unknown };
  const valid = (s: unknown): s is string => typeof s === "string" && /^[\^A-Z][A-Z0-9.$-]{0,14}$/.test(s);
  if (!Array.isArray(symbols) || !symbols.every(valid)) throw new HttpError(400, "Send symbols as a list");
  if (open != null && !valid(open)) throw new HttpError(400, "Not a symbol");
  const wanted = [...new Set([...(open ? [open] : []), ...symbols])];
  if (wanted.length > MOST_LIVE) throw new HttpError(400, `Choose at most ${MOST_LIVE} symbols`);
  return { symbols: wanted, open: open ?? null };
}

/** Keeps the latest answers, and asks Yahoo only for what has gone stale. */
export function makeLive(client: Patient, clock = Date.now) {
  const quotes = new Map<string, { quote: LiveQuote | null; fetched: number }>();
  const bars = new Map<string, { today: Today | null; fetched: number }>();
  const { ready, ask } = client;

  function askQuotes(symbols: string[]) {
    const url = `${HOST}/spark?symbols=${symbols.map((s) => encodeURIComponent(yahooName(s))).join(",")}&range=1d&interval=1d`;
    return ask(url, (answer) => {
      const found = parseSpark(symbols, answer as SparkAnswer);
      // One Yahoo has no price for is kept as such, or it would be asked for every time.
      for (const s of symbols) quotes.set(s, { quote: found.get(s) ?? null, fetched: clock() });
    });
  }

  function askBar(symbol: string) {
    return ask(`${HOST}/chart/${encodeURIComponent(yahooName(symbol))}?range=1d&interval=1d`, (answer) => {
      const chart = answer as DayAnswer;
      const bar = parseChart(symbol, chart, clock()).bars.at(-1);
      const previousClose = chart.chart.result?.[0]?.meta.chartPreviousClose ?? null;
      bars.set(symbol, { today: bar ? { symbol, bar, previousClose } : null, fetched: clock() });
    });
  }

  return async function live({ symbols, open }: ReturnType<typeof readRequest>): Promise<LiveAnswer> {
    const now = clock();
    const phase = phaseAt(now);
    if (phase === "closed") return { phase, quotes: {}, today: null };
    if (ready()) {
      const old = symbols.filter((s) => stale(quotes.get(s), now));
      const jobs: Promise<void>[] = [];
      for (let i = 0; i < old.length; i += BATCH) jobs.push(askQuotes(old.slice(i, i + BATCH)));
      if (open && stale(bars.get(open), now)) jobs.push(askBar(open));
      // Without those that a visitor's limit leaves out: the page asks again in a minute anyway.
      await Promise.allSettled(jobs);
    }
    // A stock that hasn't traded today still has yesterday's price, which the stored bars know better.
    const today = newYork(now).day;
    const traded = symbols.flatMap((s) => {
      const quote = quotes.get(s)?.quote;
      return quote && newYork(quote.at).day === today ? [[s, quote] as const] : [];
    });
    const latest = open ? bars.get(open)?.today : null;
    return { phase, quotes: Object.fromEntries(traded), today: latest?.bar.time === today ? latest : null };
  };
}

export const live = makeLive(yahooNow);
