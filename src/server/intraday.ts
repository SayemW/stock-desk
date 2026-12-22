// Prices within the day, from Yahoo: all it has the first time, and then only today's once a minute.
import { newYork } from "../shared/calendar.ts";
import { EVERY, joined, onGrid, type Every, type Intraday, type IntradayBar } from "../shared/intraday.ts";
import { phaseAt } from "../shared/live.ts";
import { HttpError } from "./fetch.ts";
import { dayOf, onLatestShares } from "./first-day.ts";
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

interface Kept {
  answer: Intraday;
  fetched: number;
  /** The latest day whose bars were compared with those before it, for a split. */
  compared?: string;
}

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

  /** Once a day, as then a split may have come that Yahoo's older bars don't have yet. */
  async function compare(key: string) {
    const found = kept.get(key), last = found?.answer.bars.at(-1);
    if (!found || !last || found.compared === dayOf(last) || !ready()) return;
    found.compared = dayOf(last);
    const { symbol, previousClose } = found.answer;
    const { bars, ratio } = await onLatestShares(client, symbol, found.answer.bars);
    if (ratio !== 1) found.answer = { ...found.answer, bars, previousClose: previousClose && previousClose * ratio };
  }

  return async function intraday(symbol: string, every: Every): Promise<Intraday> {
    const key = `${symbol} ${every}`;
    const have = kept.get(key);
    for (const range of wanted(have, every, clock())) {
      if (!ready() || kept.get(key) !== have) break;
      const url = `${HOST}/chart/${encodeURIComponent(yahooName(symbol))}?range=${range}&interval=${every}m&includePrePost=false`;
      await ask(url, (answer) => {
        const bars = onGrid(parseEntries(answer as Answer), every);
        const all = range === "1d" && have;
        const previousClose = all ? have.answer.previousClose : (answer as Answer).chart.result?.[0]?.meta.chartPreviousClose ?? null;
        kept.delete(key);
        const fetched = clock(), fetchedAt = new Date(fetched).toISOString();
        kept.set(key, { answer: { symbol, every, previousClose, bars: all ? joined(have.answer.bars, bars) : bars, fetchedAt }, fetched, ...(all && { compared: have.compared }) });
        // The one longest unused by a new answer goes.
        if (kept.size > KEPT) kept.delete(kept.keys().next().value!);
      });
    }
    await compare(key);
    const found = kept.get(key);
    if (!found) throw new HttpError(502, `No prices within the day for ${symbol} right now`);
    return found.answer;
  };
}

export const intraday = makeIntraday(yahooNow);
