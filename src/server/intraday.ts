// Prices within the day, from Yahoo: all it has the first time, and then only today's once a minute.
import { newYork } from "../shared/calendar.ts";
import { EVERY, joined, onGrid, type Every, type Intraday, type IntradayBar } from "../shared/intraday.ts";
import { phaseAt } from "../shared/live.ts";
import { HttpError } from "./fetch.ts";
import { afterSplit, dayOf, missedSplit } from "./first-day.ts";
import { HOST, stale, yahooNow, type Patient } from "./patient.ts";
import { yahooName } from "./yahoo.ts";

/**
 * As far back as Yahoo goes for each. It counts 730 sessions, but for a stock first traded within
 * them it starts at that day, and refuses if that's over 730 days ago: then two years are asked for.
 */
const RANGES: Record<Every, string[]> = { 1: ["7d"], 5: ["60d"], 15: ["60d"], 30: ["60d"], 60: ["730d", "2y"] };
/** Stocks and intervals kept in memory: a few MB. */
const KEPT = 20;
const CLOSED_FRESH = 60 * 60_000;

interface Answer {
  chart: { result?: {
    meta: { chartPreviousClose?: number | null };
    timestamp?: number[];
    indicators: { quote: Partial<Record<"open" | "high" | "low" | "close" | "volume", (number | null)[]>>[] };
  }[] };
}

const round = (x: number) => Math.round(x * 10_000) / 10_000;

/** The entries Yahoo has prices for; a bar in which nothing traded comes as nulls. */
export function parseEntries(answer: Answer): IntradayBar[] {
  const result = answer.chart.result?.[0];
  const quote = result?.indicators.quote[0] ?? {};
  return (result?.timestamp ?? []).flatMap((at, i) => {
    const open = quote.open?.[i], high = quote.high?.[i], low = quote.low?.[i], close = quote.close?.[i];
    if (open == null || high == null || low == null || close == null) return [];
    return [{ at, open: round(open), high: round(high), low: round(low), close: round(close), volume: quote.volume?.[i] ?? 0 }];
  });
}

export function readEvery(text: string | null): Every {
  const every = EVERY.find((n) => String(n) === (text ?? "5"));
  if (!every) throw new HttpError(400, `Choose ${EVERY.join(", ")} minutes`);
  return every;
}

/** Where looking for a split between the latest day and those before it stands. */
interface Look { day: string; tries: number; done: boolean; running?: Promise<void> }
/** A look that Yahoo doesn't answer is taken again with a later request, but not all day. */
const MOST_TRIES = 5;

interface Kept { answer: Intraday; fetched: number; look?: Look }

export function makeIntraday(client: Patient, clock = Date.now) {
  const { ready, ask } = client;
  const kept = new Map<string, Kept>();

  /** What to ask for, each if the one before is refused: nothing, today's bars, or all of them. */
  function wanted(have: Kept | undefined, every: Every, now: number): string[] {
    const old = phaseAt(now) === "closed" ? !have || now - have.fetched >= CLOSED_FRESH : stale(have, now);
    if (!old) return [];
    // On another day the oldest bars have moved on too, and a split may have changed them all.
    return have && newYork(have.fetched).day === newYork(now).day ? ["1d"] : RANGES[every];
  }

  /** On a split's first day Yahoo's older bars don't have it yet. Looked at once a day, by one request for all that wait. */
  async function mendSplit(key: string) {
    const found = kept.get(key), last = found?.answer.bars.at(-1);
    if (!found || !last) return;
    const day = dayOf(last);
    if (found.look?.day !== day) found.look = { day, tries: 0, done: false };
    const { look } = found;
    if (look.running) return look.running;
    if (look.done || look.tries >= MOST_TRIES || !ready()) return;
    look.tries++;
    look.running = missedSplit(client, found.answer.symbol, found.answer.bars).then((ratio) => {
      look.done = ratio !== null;
      // Newer bars may have come meanwhile, with the same look.
      const now = kept.get(key);
      if (ratio !== null && ratio !== 1 && now?.look === look) now.answer = afterSplit(now.answer, day, ratio);
    }).finally(() => delete look.running);
    return look.running;
  }

  return async function intraday(symbol: string, every: Every): Promise<Intraday> {
    const key = `${symbol} ${every}`;
    const have = kept.get(key);
    const orWhatIsKept = (error: unknown) => { if (!have) throw error; };
    for (const range of wanted(have, every, clock())) {
      if (!ready() || kept.get(key) !== have) break;
      const url = `${HOST}/chart/${encodeURIComponent(yahooName(symbol))}?range=${range}&interval=${every}m&includePrePost=false`;
      await ask(url, (answer) => {
        const bars = onGrid(parseEntries(answer as Answer), every);
        const all = range === "1d" && have;
        const previousClose = all ? have.answer.previousClose : (answer as Answer).chart.result?.[0]?.meta.chartPreviousClose ?? null;
        kept.delete(key);
        const fetched = clock(), fetchedAt = new Date(fetched).toISOString();
        kept.set(key, { answer: { symbol, every, previousClose, bars: all ? joined(have.answer.bars, bars) : bars, fetchedAt }, fetched, ...(all && { look: have.look }) });
        // The one longest unused by a new answer goes.
        if (kept.size > KEPT) kept.delete(kept.keys().next().value!);
      }).catch(orWhatIsKept);
    }
    await mendSplit(key);
    const found = kept.get(key);
    if (!found) throw new HttpError(502, `No prices within the day for ${symbol} right now`);
    return found.answer;
  };
}

export const intraday = makeIntraday(yahooNow);
