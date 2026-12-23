// Asks for the latest prices of what's on the screen while someone can see it: the open stock's every few
// seconds, those of the rows in view a few times a minute. When the market isn't open, once a minute.
import { MOST_LIVE, type LiveAnswer, type LiveQuote } from "../shared/live.ts";
import { SPARK_MOST } from "../shared/spark.ts";
import { post } from "./api.ts";
import { Refused } from "./own.ts";

export const PACE = { open: 5000, quiet: 60_000, rows: 20_000, /** After the first call that failed; twice as long after each more in a row. */ again: 1500 };
/** Always asked for: every stock's strength line is measured against it. */
export const INDEX = "^GSPC";

const newest = new Map<string, LiveQuote>();
export const latestOf = (symbol: string) => newest.get(symbol);

/** From one session to the next it's 17 hours at the least. */
export const isSameDay = (a: { at: number }, b: { at: number }) => Math.abs(a.at - b.at) < 43_200_000;

/** The newer of two prices. A trade from the stream comes without its day so far, which the server's last answer then has, stretched to it. */
function newer(had: LiveQuote | undefined, quote: LiveQuote): LiveQuote {
  if (!had || quote.whole) return quote;
  const now = quote.at < had.at ? had : quote, day = quote.soFar ?? had.soFar;
  if (now.whole || !day || !isSameDay(had, quote)) return now;
  return { ...now, soFar: { ...day, high: Math.max(day.high, now.price), low: Math.min(day.low, now.price) } };
}

/** Each stock's newest price so far: an answer can be older than the one before, as several servers keep one each. Those of a whole day are final. */
export function newestOf(quotes: Record<string, LiveQuote>): Record<string, LiveQuote> {
  return Object.fromEntries(Object.entries(quotes).map(([symbol, quote]) => {
    const now = newer(newest.get(symbol), quote);
    newest.set(symbol, now);
    return [symbol, now];
  }));
}

export interface LiveOptions {
  /** The stock on the chart, or "" before there is one. */
  open: () => string;
  /** The symbols of the table rows in view, and after them those of so many more, the way one goes. */
  rows: (more: number) => string[];
  /** Called with each answer. `today` can be for a stock no longer open: compare its symbol. */
  /** `open` is the stock the question was about, null for the rows. */
  show: (answer: LiveAnswer, open: string | null) => void;
}

const HALF_HOUR = 1_800_000;
/** While the market isn't open: a minute, or less so that the first request comes just after the opening, which is on a half hour. */
export const untilNext = (now: number) => Math.min(PACE.quiet, HALF_HOUR - now % HALF_HOUR + 500);

type Wanted = { symbols: string[]; open: string | null };

/**
 * Asks again and again, `every()` ms after the last answer. After a failure sooner, and later with each more in a
 * row, up to the quiet pace: without an answer the last prices stay, with the time they are from. `anew` is for
 * another question, which the failures before say nothing about, unless the calls of the day are used up.
 */
function rhythm(every: () => number, wanted: () => Wanted, show: LiveOptions["show"]) {
  let timer: number | undefined, request = 0, failures = 0, held = 0;
  async function ask(anew = false) {
    clearTimeout(timer);
    if (anew) failures = 0;
    if (document.hidden) return;
    const mine = ++request, what = wanted();
    let wait = held - Date.now();
    if (wait <= 0 && (what.open || what.symbols.length)) {
      const answer = await post<LiveAnswer>("live", what).catch((error: unknown) => {
        if (error instanceof Refused && error.forToday) held = Date.now() + PACE.quiet;
        return null;
      });
      if (answer) show({ ...answer, quotes: newestOf(answer.quotes) }, what.open);
      // A newer request has its own timer.
      if (mine !== request) return;
      failures = answer ? 0 : failures + 1;
      if (!answer) wait = Math.max(held - Date.now(), Math.min(PACE.quiet, PACE.again * 2 ** (failures - 1)));
      else if (answer.phase === "open") wait = Math.min(PACE.quiet, every() * (answer.slower ?? 1));
    }
    timer = window.setTimeout(() => void ask(), wait > 0 ? wait : untilNext(Date.now()));
  }
  return ask;
}

/** Prices that a panel wants beside those of the table, and what it does with them. */
export interface Also { symbols: readonly string[]; act: (quotes: Record<string, LiveQuote>) => void }

/** Rows are asked for at least so many ahead, and again once fewer than `LEFT` of them are. */
const AHEAD = 20, LEFT = 8;
/** From the last of several steps to the request, in ms. A person has 120 calls a minute, and the row has the price meanwhile. */
const SETTLED = 900;
/** So long after the last trade the stream still counts as heard, in ms. */
const HEARD = 15_000;

/** Starts asking. The server knows when the market is open, and asks nobody when it isn't. */
export function startLive({ open, rows, show }: LiveOptions) {
  const askOpen = rhythm(() => PACE.open, () => ({ symbols: [], open: open() || null }), show);
  /** `heard`: when a trade last came by itself. While they do, the rows are only asked for what these lack: the volume, and stocks that hardly trade. */
  let also: Also | null = null, heard = -Infinity;
  /** The rows of the last question. */
  let covered = new Set<string>();
  const askRows = rhythm(() => (!also && Date.now() - heard < HEARD ? PACE.quiet : PACE.rows), () => {
    const wanted = [INDEX, ...also?.symbols ?? []], count = wanted.length + rows(0).length;
    // Each twenty that is begun costs a request to Yahoo, so it's filled.
    const most = Math.min(MOST_LIVE, Math.ceil((count + AHEAD) / SPARK_MOST) * SPARK_MOST);
    covered = new Set([...wanted, ...rows(most - count)].slice(0, most));
    return { symbols: [...covered], open: null };
  }, (answer) => { show(answer, null); also?.act(answer.quotes); });
  const ask = () => { void askOpen(); void askRows(); };

  let settling: number | undefined, stepped = -Infinity, asking: number | undefined, begun = -Infinity, sure = false;
  function opened() {
    const now = Date.now(), quick = now - stepped < SETTLED * 1.3;
    stepped = now;
    clearTimeout(settling);
    settling = window.setTimeout(() => void askOpen(true), quick ? SETTLED : 250);
  }
  /** Other rows are in view. Several calls close together make one request, and going on and on at most one a second; none where all have been asked for. That's looked at later, as a step to the next stock is to be drawn first. */
  function scrolled() {
    asking ??= window.setTimeout(() => {
      asking = undefined;
      if (!sure && rows(LEFT).every((symbol) => covered.has(symbol))) return;
      sure = false;
      begun = Date.now();
      void askRows(true);
    }, Math.max(250, begun + 1000 - Date.now()));
  }

  /** Whatever was asked for before. */
  function refresh() {
    sure = true;
    scrolled();
  }

  document.addEventListener("visibilitychange", () => {
    if (!document.hidden) ask();
  });
  ask();
  return {
    refresh,
    scrolled,
    /** Another stock is open. */
    opened,
    /** A trade has come by itself; or false: none will any more, so it's back to the pace without them. */
    heard(isOn: boolean) {
      heard = isOn ? Date.now() : -Infinity;
      if (!isOn) refresh();
    },
    /** One panel at a time; null when it's closed. */
    also(next: Also | null) {
      also = next;
      if (next) refresh();
    },
  };
}
