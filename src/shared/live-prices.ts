// Prices as they move, for the stocks on the screen. One answer from Yahoo serves everybody who looks at the same stock.
import { isOpen, newYork } from "./calendar.ts";
import { MOST_LIVE, phaseAt, type LiveAnswer, type LiveQuote, type Today } from "./live.ts";
import { outsideStale, outsideUrl, readOutside, stillOutside, type Outside, type OutsideAnswer } from "./outside-hours.ts";
import { percentChange } from "./series.ts";
import { readSpark, SPARK_MOST, sparkUrl, yahooName, type SparkAnswer, type SparkDay } from "./spark.ts";
import { HttpError } from "./http-error.ts";
import { allowance } from "./allowance.ts";
import { HOST, stale, type Patient } from "./patient.ts";
import { parseChart } from "./yahoo-chart.ts";

/** How old the open stock's price may be, and the others', in ms: just under the page's own pace. */
export const FRESH = { open: 4500, rows: 19_000 };

/** The most to ask Yahoo for by itself, for everybody together. A page with 80 rows takes about 27 a minute; an arrow key held down would take 200. */
const MOST = { burst: 30, perSecond: 1 };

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

const withBar = (quote: LiveQuote, { bar: { close }, previousClose }: Today): LiveQuote =>
  ({ ...quote, price: close, change: previousClose ? percentChange(close, previousClose) : quote.change });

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

/** The latest answers, by symbol; null where Yahoo has none. */
export interface Kept {
  quotes: Map<string, { quote: LiveQuote | null; fetched: number }>;
  bars: Map<string, { today: Today | null; fetched: number }>;
  beyond: Map<string, { outside: Outside | null; fetched: number }>;
}
export const nothingKept = (): Kept => ({ quotes: new Map(), bars: new Map(), beyond: new Map() });
export const liveBudget = (clock = Date.now) => allowance(MOST, clock);

/** The open stock's price after the close and before the open. An index has none. */
function makeOutside({ ready, ask }: Patient, clock: () => number, beyond: Kept["beyond"]) {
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

/** Keeps the latest answers, and asks Yahoo only for what has gone stale. `kept` and `budget` can outlive it, and be shared. */
export function makeLive(client: Patient, clock = Date.now, kept = nothingKept(), budget = liveBudget(clock)) {
  const { quotes, bars } = kept, outsideOf = makeOutside(client, clock, kept.beyond);
  const { ready, ask } = client, spare = () => ready() && budget("live") === 0;
  /** The request each row is in already: with other rows in view it would be asked for in another one, too. */
  const asking = new Map<string, Promise<void>>();

  function askQuotes(symbols: string[]) {
    const url = sparkUrl(symbols.map(yahooName));
    // By when it was asked: an answer on its way at the minute the day ends may still miss some.
    const over = phaseAt(clock()) === "after";
    const job = ask(url, (answer) => {
      const found = parseSpark(symbols, answer as SparkAnswer, over);
      // One Yahoo has no price for is kept as such, or it would be asked for every time.
      for (const s of symbols) quotes.set(s, { quote: found.get(s) ?? null, fetched: clock() });
    }).finally(() => { for (const s of symbols) asking.delete(s); });
    for (const s of symbols) asking.set(s, job);
    return job;
  }

  function askBar(symbol: string) {
    return ask(`${HOST}/chart/${encodeURIComponent(yahooName(symbol))}?range=1d&interval=1d`, (answer) => {
      const chart = answer as DayAnswer;
      const bar = parseChart(symbol, chart, clock()).bars.at(-1);
      const { chartPreviousClose: previousClose = null, regularMarketTime = 0 } = chart.chart.result?.[0]?.meta ?? {};
      bars.set(symbol, { today: bar ? { symbol, bar, previousClose, at: regularMarketTime * 1000 } : null, fetched: clock() });
    }, () => bars.set(symbol, { today: null, fetched: clock() }));
  }

  return async function live({ symbols, open }: ReturnType<typeof readRequest>): Promise<LiveAnswer> {
    const now = clock();
    const phase = phaseAt(now);
    const beside = outsideOf(open, now);
    if (phase === "closed") return { phase, quotes: {}, today: null, ...(await beside) };
    // The open stock first. With nothing to spare, what's kept is the answer.
    const jobs: (Promise<void> | undefined)[] = [];
    if (open && stale(bars.get(open), now, FRESH.open) && spare()) jobs.push(askBar(open));
    const old = symbols.filter((s) => stale(quotes.get(s), now, FRESH.rows));
    jobs.push(...old.map((s) => asking.get(s)));
    const others = old.filter((s) => !asking.has(s));
    for (let i = 0; i < others.length; i += SPARK_MOST) if (spare()) jobs.push(askQuotes(others.slice(i, i + SPARK_MOST)));
    await Promise.all(jobs);
    // A stock that hasn't traded today still has yesterday's price, which the stored bars know better.
    const today = newYork(now).day;
    const traded = symbols.flatMap((s) => {
      const quote = quotes.get(s)?.quote;
      return quote && newYork(quote.at).day === today ? [[s, quote] as const] : [];
    });
    const found = open ? bars.get(open)?.today : null, latest = found?.bar.time === today ? found : null;
    const answer = Object.fromEntries(traded), quote = open ? answer[open] : undefined;
    // The bar is asked for more often: the row of the open stock shows the same price as its chart.
    if (open && quote && latest) answer[open] = withBar(quote, latest);
    return { phase, quotes: answer, today: latest, ...(await beside) };
  };
}
