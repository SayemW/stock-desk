// Today's prices as far as the page has heard them, by stock, so that one opened from the table shows its price at once.
import { newYork } from "../shared/calendar.ts";
import { isEarly, isLater, type LiveAnswer, type LiveQuote, type Today } from "../shared/live.ts";
import type { History } from "../shared/types.ts";

/** The close before, by which a split of today shows. */
const closeBefore = ({ price, change }: LiveQuote) => (change === null ? null : price / (1 + change / 100));

const dayOf = (quote: LiveQuote | undefined) => quote?.whole ?? quote?.soFar;

/** The day's bar as it was last seen, at the row's price where that is later. */
function atRow(seen: Today, quote: LiveQuote | undefined): Today {
  const { bar } = seen, day = dayOf(quote);
  if (!quote || !day || !(bar.partial ? isLater(quote, seen.at) : quote.at > seen.at) || newYork(quote.at).day !== bar.time) return seen;
  const { price: close, at } = quote, { high, low, volume } = day;
  // An opening price from the first minutes may be yesterday's, which can't be told any more by a later time.
  return { ...seen, at, bar: { ...bar, open: isEarly(seen.at) && !isEarly(at) ? NaN : bar.open, close, high: Math.max(bar.high, high, close), low: Math.min(bar.low, low, close), volume: Math.max(bar.volume, volume) } };
}

/** The day as a row has it: its opening price isn't known. */
function rowDay(symbol: string, quote: LiveQuote | undefined): Today | null {
  const day = dayOf(quote);
  if (!quote || !day) return null;
  const { price: close, at } = quote, { high, low, volume } = day;
  const bar = { time: newYork(at).day, open: NaN, high: Math.max(high, close), low: Math.min(low, close), close, volume, ...(!quote.whole && { partial: true }) };
  return { symbol, at, previousClose: closeBefore(quote), bar };
}

export function makeToday() {
  const bars = new Map<string, Today>(), quotes = new Map<string, LiveQuote>();
  function of(symbol: string): Today | null {
    const seen = bars.get(symbol), quote = quotes.get(symbol), row = rowDay(symbol, quote);
    return seen && !(row && row.bar.time > seen.bar.time) ? atRow(seen, quote) : row;
  }
  /** The stock's day where these prices don't have it yet: they may be of later, as those of a night. */
  function since({ symbol, bars: had, fetchedAt }: History): Today | null {
    const today = of(symbol);
    return today && (today.bar.time > (had.at(-1)?.time ?? "") || today.at > Date.parse(fetchedAt)) ? today : null;
  }
  return {
    /** Two answers can come from two places, and the later one be from before. */
    hear({ today, quotes: next }: Pick<LiveAnswer, "today" | "quotes">) {
      if (today && !(today.at < (bars.get(today.symbol)?.at ?? 0))) bars.set(today.symbol, today);
      // One from the stream has only its price: taken for the day's latest, the high and low of the trades before it would be lost.
      for (const [symbol, quote] of Object.entries(next)) if (dayOf(quote)) quotes.set(symbol, quote);
    },
    of,
    since,
    /** Whether only the stock's row has newer prices than these. */
    isRows: (history: History) => Number.isNaN(since(history)?.bar.open),
  };
}
