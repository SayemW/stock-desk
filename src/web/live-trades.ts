// The open stock and the rows in view trade by trade: Yahoo's stream, and what the page does with it. Fetched once the page has opened.
import { isGroup } from "../shared/industry.ts";
import type { LiveQuote, Today } from "../shared/live.ts";
import type { Outside } from "../shared/outside-hours.ts";
import { percentChange } from "../shared/series.ts";
import { makeDoubts, makeTrades, type Trade } from "../shared/trades.ts";
import { latestOf, newestOf } from "./live.ts";
import { pastDay } from "./past.ts";
import { startStream } from "./stream.ts";

/** The open stock's trades are drawn this many ms apart at the least, those of the rows all together. */
const DRAWN = 300, ROWS_DRAWN = 1000;
/** After a step to another stock the rows wait so long, in ms: going fast through a list, each step has the page's time to itself. */
const STEPPED = 500;
/** How often the server is asked at most because a stock has traded for which there is no day yet. */
const ASKED = 15_000;
/** Rows above and below those in view that are followed too, so that one coming into view has its price. */
const BESIDE = 5;

/** What of `StockView` this needs. */
interface Shown {
  symbol: string;
  onto: (today: Today) => Today;
  readonly today: Today | null;
  /** Draws them; false where there is no day of the stock that they could go with. */
  traded(trades: readonly Trade[]): boolean;
  quote(): Record<string, LiveQuote>;
  /** Keeps other stocks' prices for when one of them is opened. */
  hear(quotes: Record<string, LiveQuote>): void;
}

export interface TradesOptions {
  /** The stock whose trades are wanted, or "" for none. */
  open: () => string;
  /** The symbols of the rows in view, and after them of so many more below, or above where it's less than 0. */
  rows: (more: number) => string[];
  live: {
    /** Has the server asked about the open stock. */
    opened: () => void;
    /** Whether the rows' trades come by themselves, so that the server needn't be asked about the rows so often. */
    heard: (isOn: boolean) => void;
  };
  stock: Shown;
  outside: (trade?: Outside) => void;
  /** The latest prices, for the table and the time over it. */
  show: (quotes: Record<string, LiveQuote>) => void;
}

/** From one session to the next it's 17 hours at the least. */
const isSameDay = (one: number, other: number) => Math.abs(one - other) < 43_200_000;

/** The day so far that the server last said, stretched to a trade since. */
const stretched = ({ high, low, volume }: NonNullable<LiveQuote["soFar"]>, price: number) => ({ soFar: { high: Math.max(high, price), low: Math.min(low, price), volume } });

/** The close that a price is compared with, as the server has it. */
const closeBefore = ({ price, change }: LiveQuote) => (change === null ? undefined : price / (1 + change / 100));

/** A row's price after a trade, given the one before it on the same day. */
function atTrade(had: LiveQuote | null, { price, at, before }: Trade): LiveQuote {
  const close = (had && closeBefore(had)) ?? before;
  return { price, change: close ? percentChange(price, close) : null, at, traded: true, ...(had?.soFar && stretched(had.soFar, price)) };
}

/** The rows' prices from their trades, handed on now and then. */
export function makeRowTrades(latest: (symbol: string) => LiveQuote | undefined, show: (quotes: Record<string, LiveQuote>) => void) {
  const isLikely = makeDoubts();
  let fresh = new Map<string, LiveQuote>(), drawing: number | undefined;
  function draw() {
    const quotes = Object.fromEntries(fresh);
    drawing = undefined;
    fresh = new Map();
    // On a past day the table has that day's prices.
    if (!pastDay()) show(quotes);
  }
  /** Another stock is open. */
  function stepped() {
    if (drawing === undefined) return;
    clearTimeout(drawing);
    drawing = window.setTimeout(draw, STEPPED);
  }
  function add(trade: Trade) {
    const { symbol, at } = trade;
    const known = fresh.get(symbol) ?? latest(symbol), had = known && isSameDay(known.at, at) ? known : null;
    // A day that's over is final.
    if (had?.whole || (had && at < had.at) || !isLikely(trade, had?.price ?? null)) return;
    fresh.set(symbol, atTrade(had, trade));
    drawing ??= window.setTimeout(draw, ROWS_DRAWN);
  }
  return { add, stepped };
}

/** Gives back what is to be called when another stock is open. */
export function startTrades({ open, rows, live, stock, outside, show }: TradesOptions) {
  const trades = makeTrades();
  let fresh: Trade[] = [], drawing: number | undefined, asked = -Infinity;
  stock.onto = trades.onto;
  const others = makeRowTrades(latestOf, (quotes) => {
    // One opened since then has a price of its own.
    delete quotes[open()];
    const now = newestOf(quotes);
    stock.hear(now);
    show(now);
  });

  function draw() {
    drawing = undefined;
    const mine = fresh.filter(({ symbol }) => symbol === open());
    fresh = [];
    if (!mine.length) return;
    if (stock.traded(mine)) return show(stock.quote());
    if (Date.now() - asked < ASKED) return;
    asked = Date.now();
    live.opened();
  }
  const { opened, scrolled } = startStream({
    open, heard: outside, look: outside, ended: () => live.heard(false),
    rows: () => (pastDay() ? [] : [...rows(BESIDE), ...rows(-BESIDE)].filter((symbol) => !isGroup(symbol) && !symbol.startsWith("^"))),
    traded(trade) {
      if (trade.symbol !== open()) {
        // Not for the open one's: they say nothing of the rows.
        live.heard(true);
        return others.add(trade);
      }
      if (!trades.add(trade, stock.today)) return;
      fresh.push(trade);
      drawing ??= window.setTimeout(draw, DRAWN);
    },
  });
  document.addEventListener("visible-rows-changed", scrolled);
  return () => {
    opened();
    others.stepped();
  };
}
