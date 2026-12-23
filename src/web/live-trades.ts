// The open stock trade by trade: Yahoo's stream, and what the page does with it. Fetched once the page has opened.
import type { LiveQuote, Today } from "../shared/live.ts";
import type { Outside } from "../shared/outside-hours.ts";
import { makeTrades, type Trade } from "../shared/trades.ts";
import { startStream } from "./stream.ts";

/** Trades are drawn this many ms apart at the least. */
const DRAWN = 300;
/** How often the server is asked at most because a stock has traded for which there is no day yet. */
const ASKED = 15_000;

/** What of `StockView` this needs. */
interface Shown {
  symbol: string;
  onto: (today: Today) => Today;
  readonly today: Today | null;
  /** Draws them; false where there is no day of the stock that they could go with. */
  traded(trades: readonly Trade[]): boolean;
  quote(): Record<string, LiveQuote>;
}

export interface TradesOptions {
  /** The stock whose trades are wanted, or "" for none. */
  open: () => string;
  stock: Shown;
  outside: (trade?: Outside) => void;
  /** Has the server asked. */
  ask: () => void;
  /** The open stock's latest price, for the table and the time over it. */
  show: (quotes: Record<string, LiveQuote>) => void;
}

/** Gives back what is to be called when another stock is open. */
export function startTrades({ open, stock, outside, ask, show }: TradesOptions) {
  const trades = makeTrades();
  let fresh: Trade[] = [], drawing: number | undefined, asked = -Infinity;
  stock.onto = trades.onto;

  function draw() {
    drawing = undefined;
    const mine = fresh.filter(({ symbol }) => symbol === open());
    fresh = [];
    if (!mine.length) return;
    if (stock.traded(mine)) return show(stock.quote());
    if (Date.now() - asked < ASKED) return;
    asked = Date.now();
    ask();
  }
  return startStream({
    open, heard: outside, look: outside,
    traded(trade) {
      if (!trades.add(trade, stock.today)) return;
      fresh.push(trade);
      drawing ??= window.setTimeout(draw, DRAWN);
    },
  });
}
