// Prices as they move, for the stocks on the screen. One answer from Yahoo serves everybody who looks at the same stock.
import { isOpen, newYork, sessionBefore } from "./calendar.ts";
import { isRangeOff, withOwnRange } from "./day-range.ts";
import { MOST_LIVE, phaseAt, type LiveAnswer, type LiveQuote, type Today } from "./live.ts";
import { outsideStale, outsidesUrl, outsideUrl, readOutside, readOutsides, stillOutside, type Outside, type OutsideAnswer, type OutsidesAnswer } from "./outside-hours.ts";
import { percentChange } from "./series.ts";
import { readSpark, SPARK_MOST, sparkUrl, yahooName, type SparkAnswer, type SparkDay } from "./spark.ts";
import { HttpError } from "./http-error.ts";
import { allowance } from "./allowance.ts";
import { HOST, stale, type Patient } from "./patient.ts";
import { withoutPartVolumes } from "./unknown-days.ts";
import { NOT_KNOWN } from "./volume.ts";
import { parseChart } from "./yahoo-chart.ts";

/** How old the open stock's price may be, and the others', in ms: just under the page's own pace. */
export const FRESH = { open: 4500, rows: 19_000 };

/** The most to ask Yahoo for by itself, for everybody together. A page with 80 rows takes about 27 a minute; an arrow key held down would take 200. */
const MOST = { burst: 30, perSecond: 1 };
/** So many of them only the open stock may take: the rows wait first. */
const FOR_OPEN = 10;

export type DayAnswer = Parameters<typeof parseChart>[1] & { chart: { result?: { meta: { chartPreviousClose?: number | null }; timestamp?: number[] }[] } };

const isIndex = (symbol: string) => symbol.startsWith("^");

/**
 * What a day has beside its price, where Yahoo has all of it, on the same shares: a whole day's once it's over. Its volume can still be too low
 * then, and is final by the next morning. An index's may be only a part, which shows next to the days before alone.
 */
function rest(symbol: string, { price: close, high, low, volume }: SparkDay, over: boolean): Pick<LiveQuote, "whole" | "soFar"> {
  if (high === null || low === null || isRangeOff(close, high, low)) return {};
  if (over) return { whole: { close, high, low, volume: isIndex(symbol) ? NOT_KNOWN : volume ?? NOT_KNOWN } };
  return volume === null ? {} : { soFar: { high, low, volume } };
}

/** The latest price of each symbol that Yahoo has one for; of one with a price alone the row keeps its last full day. `over`: the day is, so its high and low are a whole day's. */
export function parseSpark(symbols: string[], answer: SparkAnswer, over: boolean): Map<string, LiveQuote> {
  const days = readSpark(answer);
  return new Map(symbols.flatMap((symbol) => {
    const day = days.get(yahooName(symbol));
    if (!day || day.isBare) return [];
    const { price, previousClose, at } = day;
    return [[symbol, { price, change: previousClose ? percentChange(price, previousClose) : null, at, ...rest(symbol, day, over) }] as const];
  }));
}

/** The day's own bar is asked for more often than the row, so its volume is the newer one. */
const withBar = (quote: LiveQuote, { bar: { close, high, low, volume, partial }, previousClose, at }: Today): LiveQuote => ({
  ...quote, price: close, at: at || quote.at, change: previousClose ? percentChange(close, previousClose) : quote.change,
  ...(quote.whole && !partial && { whole: { close, high, low, volume } }),
});

/** What the row of the open stock shows, from its bar while that still moves. */
const rowOf = ({ bar: { close: price, high, low, volume }, previousClose, at }: Today): LiveQuote =>
  ({ price, change: previousClose ? percentChange(price, previousClose) : null, at, soFar: { high, low, volume } });

/** So often the open stock's bar is asked for in the evening, in ms: its volume goes on growing for hours. */
const AGAIN = 30 * 60_000;

/** The latest day of an answer, which is of that day alone or, for an index in the evening, of a month. */
function readDay(symbol: string, answer: DayAnswer, isMonth: boolean, now: number): Today | null {
  const all = parseChart(symbol, answer, now).bars, [before, bar] = isMonth ? withoutPartVolumes(all).slice(-2) : [undefined, all.at(-1)];
  if (!bar) return null;
  const { meta, timestamp } = answer.chart.result?.[0] ?? {}, { chartPreviousClose = null, regularMarketTime = timestamp?.at(-1) ?? 0 } = meta ?? {};
  // In a month's answer the head has the close before the month.
  const close = before?.time === sessionBefore(bar.time) ? before.close : null;
  // Of an earlier day than the bar, the head has another day's close before (`isBare` in spark.ts).
  if (newYork(regularMarketTime * 1000).day < bar.time) return null;
  return { symbol, bar: withOwnRange(bar), previousClose: isMonth ? close : chartPreviousClose, at: regularMarketTime * 1000 };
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

/** The latest answers, by symbol; null where Yahoo has none. */
export interface Kept {
  quotes: Map<string, { quote: LiveQuote | null; fetched: number }>;
  bars: Map<string, { today: Today | null; fetched: number }>;
  beyond: Map<string, { outside: Outside | null; fetched: number }>;
}
export const nothingKept = (): Kept => ({ quotes: new Map(), bars: new Map(), beyond: new Map() });
export const liveBudget = (clock = Date.now) => allowance(MOST, clock);

/**
 * Asks for many stocks, as many in one request as Yahoo takes. A stock that is in a request already isn't asked for
 * in another one, with other rows in view. `keep` is told when an answer was asked for, too.
 */
function inBatches({ ask }: Patient, clock: () => number, spare: () => boolean, urlOf: (names: string[], now: number) => string, keep: (symbols: string[], answer: unknown, asked: number) => void) {
  const asking = new Map<string, Promise<void>>();
  function askOne(symbols: string[]) {
    const asked = clock();
    const job = ask(urlOf(symbols.map(yahooName), asked), (answer) => keep(symbols, answer, asked)).finally(() => { for (const s of symbols) asking.delete(s); });
    for (const s of symbols) asking.set(s, job);
    return job;
  }
  return async (old: string[]) => {
    const jobs = old.map((s) => asking.get(s)), others = old.filter((s) => !asking.has(s));
    // With nothing to spare, what's kept is the answer.
    for (let i = 0; i < others.length; i += SPARK_MOST) if (spare()) jobs.push(askOne(others.slice(i, i + SPARK_MOST)));
    await Promise.all(jobs);
  };
}

const hasOutside = (symbol: string, now: number) => !isIndex(symbol) && !isOpen(now);

/** The rows' prices after the close and before the open, kept with the open stock's. */
function makeOutsides(client: Patient, clock: () => number, beyond: Kept["beyond"], spare: () => boolean) {
  const askFor = inBatches(client, clock, spare, outsidesUrl, (symbols, answer) => {
    const fetched = clock(), found = readOutsides(symbols, answer as OutsidesAnswer, fetched);
    for (const s of symbols) beyond.set(s, { outside: found.get(s) ?? null, fetched });
  });
  return async function outsidesOf(symbols: string[], now: number): Promise<Pick<LiveAnswer, "outsides">> {
    const wanted = symbols.filter((s) => hasOutside(s, now));
    await askFor(wanted.filter((s) => { const kept = beyond.get(s); return !kept || outsideStale(kept.fetched, now); }));
    const outsides = wanted.flatMap((s) => { const outside = beyond.get(s)?.outside; return outside && stillOutside(outside, now) ? [outside] : []; });
    return outsides.length ? { outsides } : {};
  };
}

/** The open stock's price after the close and before the open. An index has none. */
function makeOutside({ ready, ask }: Patient, clock: () => number, beyond: Kept["beyond"]) {
  return async function outsideOf(symbol: string | null, now: number): Promise<Pick<LiveAnswer, "outside">> {
    if (!symbol || !hasOutside(symbol, now)) return {};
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
  const { ready, ask, why } = client, spare = (spared = FOR_OPEN) => ready() && budget("live", spared) === 0;
  const outsidesOf = makeOutsides(client, clock, kept.beyond, spare);
  const askQuotes = inBatches(client, clock, spare, sparkUrl, (symbols, answer, asked) => {
    // By when it was asked: an answer on its way at the minute the day ends may still miss some.
    const found = parseSpark(symbols, answer as SparkAnswer, phaseAt(asked) === "after");
    // One Yahoo has no price for is kept as such, or it would be asked for every time.
    for (const s of symbols) quotes.set(s, { quote: found.get(s) ?? null, fetched: clock() });
  });

  function askBar(symbol: string) {
    // Only next to the days before does it show that an index's volume is just a part.
    const isMonth = isIndex(symbol) && !isOpen(clock());
    return ask(`${HOST}/chart/${encodeURIComponent(yahooName(symbol))}?range=${isMonth ? "1mo" : "1d"}&interval=1d`, (answer) => {
      const fetched = clock(), today = readDay(symbol, answer as DayAnswer, isMonth, fetched);
      bars.set(symbol, { today, fetched });
      if (today && phaseAt(fetched) === "open") quotes.set(symbol, { quote: rowOf(today), fetched });
    }, () => bars.set(symbol, { today: null, fetched: clock() }));
  }

  /** For a stock without a price of today: whether that is so, or it only couldn't be asked. */
  const lateOf = (open: string | null, phase: LiveAnswer["phase"], now: number): Pick<LiveAnswer, "late"> =>
    (open && phase === "open" && stale(bars.get(open), now, FRESH.open) ? { late: why() || "busy" } : {});

  return async function live({ symbols, open }: ReturnType<typeof readRequest>): Promise<LiveAnswer> {
    const now = clock();
    const phase = phaseAt(now);
    const beside = () => Promise.all([outsideOf(open, now), outsidesOf(symbols.filter((s) => s !== open), now)]).then(([one, others]) => ({ ...one, ...others }));
    if (phase === "closed") return { phase, quotes: {}, today: null, ...(await beside()) };
    // The open stock first.
    const bar = open && (stale(bars.get(open), now, FRESH.open) || now - bars.get(open)!.fetched >= AGAIN) && spare(0) ? askBar(open) : null;
    // While its bar moves, that has what its row needs.
    const rows = askQuotes(symbols.filter((s) => (s !== open || phase === "after") && stale(quotes.get(s), now, FRESH.rows))), outsides = beside();
    await Promise.all([bar, rows]);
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
    return { phase, quotes: answer, today: latest, ...(!latest && lateOf(open, phase, now)), ...(await outsides) };
  };
}
