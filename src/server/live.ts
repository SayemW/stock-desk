// Prices as they move: a few Yahoo requests a minute for the stocks on the screen, shared by every tab.
import { isOpen, newYork } from "../shared/calendar.ts";
import { MOST_LIVE, phaseAt, type LiveAnswer, type LiveQuote, type Today } from "../shared/live.ts";
import { outsideStale, outsideUrl, readOutside, stillOutside, type Outside, type OutsideAnswer } from "../shared/outside-hours.ts";
import { percentChange } from "../shared/series.ts";
import { readSpark, SPARK_MOST, sparkUrl, type SparkAnswer, type SparkDay } from "../shared/spark.ts";
import { HttpError } from "./fetch.ts";
import { HOST, stale, yahooNow, type Patient } from "./patient.ts";
import { parseChart, yahooName } from "./yahoo.ts";

export type DayAnswer = Parameters<typeof parseChart>[1] & { chart: { result?: { meta: { chartPreviousClose?: number | null } }[] } };

/** The day from open to close, where Yahoo has all of it. */
const wholeDay = ({ price: close, high, low, volume }: SparkDay) => (high === null || low === null || volume === null ? undefined : { close, high, low, volume });

/** The latest price of each symbol that Yahoo has one for. `over`: the day is, so its volume is a whole day's. */
export function parseSpark(symbols: string[], answer: SparkAnswer, over: boolean): Map<string, LiveQuote> {
  const days = readSpark(answer);
  return new Map(symbols.flatMap((symbol) => {
    const day = days.get(yahooName(symbol));
    if (!day) return [];
    const { price, previousClose, at } = day, whole = over ? wholeDay(day) : undefined;
    return [[symbol, { price, change: previousClose ? percentChange(price, previousClose) : null, at, ...(whole && { whole }) }] as const];
  }));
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

/** The open stock's price after the close and before the open. An index has none. */
function makeOutside({ ready, ask }: Patient, clock: () => number) {
  const beyond = new Map<string, { outside: Outside | null; fetched: number }>();
  return async function outsideOf(symbol: string | null, now: number): Promise<Pick<LiveAnswer, "outside">> {
    if (!symbol || symbol.startsWith("^") || isOpen(now)) return {};
    const kept = beyond.get(symbol);
    if (ready() && (!kept || outsideStale(kept.fetched, now))) {
      await ask(outsideUrl(HOST, yahooName(symbol)), (answer) => {
        beyond.set(symbol, { outside: readOutside(symbol, answer as OutsideAnswer, clock()), fetched: clock() });
      });
    }
    const outside = beyond.get(symbol)?.outside;
    // Where nothing newer could be had, an old one isn't shown.
    return outside && stillOutside(outside, now) ? { outside } : {};
  };
}

/** Keeps the latest answers, and asks Yahoo only for what has gone stale. */
export function makeLive(client: Patient, clock = Date.now) {
  const quotes = new Map<string, { quote: LiveQuote | null; fetched: number }>();
  const bars = new Map<string, { today: Today | null; fetched: number }>();
  const outsideOf = makeOutside(client, clock);
  const { ready, ask } = client;

  function askQuotes(symbols: string[]) {
    const url = sparkUrl(symbols.map(yahooName));
    // By when it was asked: an answer on its way at the minute the day ends may still miss some.
    const over = phaseAt(clock()) === "after";
    return ask(url, (answer) => {
      const found = parseSpark(symbols, answer as SparkAnswer, over);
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
    const beside = outsideOf(open, now);
    if (phase === "closed") return { phase, quotes: {}, today: null, ...(await beside) };
    if (ready()) {
      const old = symbols.filter((s) => stale(quotes.get(s), now));
      const jobs: Promise<void>[] = [];
      for (let i = 0; i < old.length; i += SPARK_MOST) jobs.push(askQuotes(old.slice(i, i + SPARK_MOST)));
      if (open && stale(bars.get(open), now)) jobs.push(askBar(open));
      await Promise.all(jobs);
    }
    // A stock that hasn't traded today still has yesterday's price, which the stored bars know better.
    const today = newYork(now).day;
    const traded = symbols.flatMap((s) => {
      const quote = quotes.get(s)?.quote;
      return quote && newYork(quote.at).day === today ? [[s, quote] as const] : [];
    });
    const latest = open ? bars.get(open)?.today : null;
    return { phase, quotes: Object.fromEntries(traded), today: latest?.bar.time === today ? latest : null, ...(await beside) };
  };
}

export const live = makeLive(yahooNow);
