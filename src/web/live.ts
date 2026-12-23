// Asks for the latest prices of what's on the screen while someone can see it: the open stock's every few
// seconds, those of the rows in view a few times a minute. When the market isn't open, once a minute.
import { MOST_LIVE, type LiveAnswer, type LiveQuote } from "../shared/live.ts";
import { post } from "./api.ts";

export const PACE = { open: 5000, quiet: 60_000, rows: 20_000 };
/** Always asked for: every stock's strength line is measured against it. */
export const INDEX = "^GSPC";

const newest = new Map<string, LiveQuote>();
/** Each stock's newest price so far: an answer can be older than the one before, as several servers keep one each. Those of a whole day are final. */
export function newestOf(quotes: Record<string, LiveQuote>): Record<string, LiveQuote> {
  return Object.fromEntries(Object.entries(quotes).map(([symbol, quote]) => {
    const had = newest.get(symbol), now = had && !quote.whole && quote.at < had.at ? had : quote;
    newest.set(symbol, now);
    return [symbol, now];
  }));
}

export interface LiveOptions {
  /** The stock on the chart, or "" before there is one. */
  open: () => string;
  /** The symbols of the table rows in view. */
  rows: () => string[];
  /** Called with each answer. `today` can be for a stock no longer open: compare its symbol. */
  /** `open` is the stock the question was about, null for the rows. */
  show: (answer: LiveAnswer, open: string | null) => void;
}

const HALF_HOUR = 1_800_000;
/** While the market isn't open: a minute, or less so that the first request comes just after the opening, which is on a half hour. */
export const untilNext = (now: number) => Math.min(PACE.quiet, HALF_HOUR - now % HALF_HOUR + 500);

type Wanted = { symbols: string[]; open: string | null };

/**
 * Asks again and again, `every` ms after the last answer. Each failure in a row doubles that, up to the
 * quiet pace: without an answer the last prices stay, with the time they are from.
 */
function rhythm(every: number, wanted: () => Wanted, show: LiveOptions["show"]) {
  let timer: number | undefined, request = 0, failures = 0;
  async function ask() {
    clearTimeout(timer);
    if (document.hidden) return;
    const mine = ++request, what = wanted();
    let wait = 0;
    if (what.open || what.symbols.length) {
      const answer = await post<LiveAnswer>("live", what).catch(() => null);
      // A newer request has its own answer and its own timer.
      if (mine !== request) return;
      failures = answer ? 0 : failures + 1;
      if (answer) show({ ...answer, quotes: newestOf(answer.quotes) }, what.open);
      if (!answer || answer.phase === "open") wait = Math.min(PACE.quiet, every * (answer?.slower ?? 1) * 2 ** failures);
    }
    timer = window.setTimeout(() => void ask(), wait || untilNext(Date.now()));
  }
  return ask;
}

/** Prices that a panel wants beside those of the table, and what it does with them. */
export interface Also { symbols: readonly string[]; act: (quotes: Record<string, LiveQuote>) => void }

/** Starts asking. The server knows when the market is open, and asks nobody when it isn't. */
export function startLive({ open, rows, show }: LiveOptions) {
  const askOpen = rhythm(PACE.open, () => ({ symbols: [], open: open() || null }), show);
  let also: Also | null = null;
  const askRows = rhythm(PACE.rows, () => {
    const all = new Set([INDEX, ...also?.symbols ?? [], ...rows()]);
    // The open stock has its own rhythm, but a panel hears of it here.
    if (!also?.symbols.includes(open())) all.delete(open());
    return { symbols: [...all].slice(0, MOST_LIVE), open: null };
  }, (answer) => { show(answer, null); also?.act(answer.quotes); });
  const ask = () => { void askOpen(); void askRows(); };

  /** Several calls close together make one request. */
  function soon(act: () => unknown) {
    let timer: number | undefined;
    return () => {
      clearTimeout(timer);
      timer = window.setTimeout(act, 250);
    };
  }
  const refresh = soon(askRows);

  document.addEventListener("visibilitychange", () => {
    if (!document.hidden) ask();
  });
  ask();
  return {
    /** Other rows are in view. */
    refresh,
    /** Another stock is open. */
    opened: soon(askOpen),
    /** One panel at a time; null when it's closed. */
    also(next: Also | null) {
      also = next;
      if (next) refresh();
    },
  };
}
