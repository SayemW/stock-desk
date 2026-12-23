// Today's prices as far as the page has heard them, by stock, so that one opened from the table shows its price at once.
import { newYork } from "../shared/calendar.ts";
import { withToday, type LiveAnswer, type LiveQuote, type Today } from "../shared/live.ts";
import type { History } from "../shared/types.ts";

/** The close before, by which a split of today shows. */
const closeBefore = ({ price, change }: LiveQuote) => (change === null ? null : price / (1 + change / 100));

const dayOf = (quote: LiveQuote | undefined) => quote?.whole ?? quote?.soFar;

/** The day's bar as it was last seen, at the row's price where that is later. */
function atRow(seen: Today, quote: LiveQuote | undefined): Today {
  const { bar } = seen, day = dayOf(quote);
  if (!quote || !day || quote.at <= seen.at || newYork(quote.at).day !== bar.time) return seen;
  const { price: close, at } = quote, { high, low, volume } = day;
  return { ...seen, at, bar: { ...bar, close, high: Math.max(bar.high, high, close), low: Math.min(bar.low, low, close), volume: Math.max(bar.volume, volume) } };
}

export function makeToday() {
  const bars = new Map<string, Today>(), quotes = new Map<string, LiveQuote>();
  const of = (symbol: string) => { const seen = bars.get(symbol); return seen ? atRow(seen, quotes.get(symbol)) : null; };
  return {
    /** Two answers can come from two places, and the later one be from before. */
    hear({ today, quotes: next }: Pick<LiveAnswer, "today" | "quotes">) {
      if (today && !(today.at < (bars.get(today.symbol)?.at ?? 0))) bars.set(today.symbol, today);
      // One from the stream has only its price: taken for the day's latest, the high and low of the trades before it would be lost.
      for (const [symbol, quote] of Object.entries(next)) if (dayOf(quote)) quotes.set(symbol, quote);
    },
    of,
    /** The stock's day where these prices don't have it yet: they may be of later, as those of a night. */
    since({ symbol, bars: had, fetchedAt }: History): Today | null {
      const today = of(symbol);
      return today && (today.bar.time > (had.at(-1)?.time ?? "") || today.at > Date.parse(fetchedAt)) ? today : null;
    },
    /** For the line above the chart: where only the row's price is known, the prices with it. Not for the chart, as the day's opening price isn't among what a row has. */
    withRow(history: History): History {
      const quote = quotes.get(history.symbol), day = dayOf(quote), time = quote ? newYork(quote.at).day : "";
      if (!quote || !day || time <= (history.bars.at(-1)?.time ?? "")) return history;
      const { price } = quote, bar = { time, open: price, high: Math.max(day.high, price), low: Math.min(day.low, price), close: price, volume: day.volume, ...(!quote.whole && { partial: true }) };
      return withToday(history, { bar, previousClose: closeBefore(quote) }) ?? history;
    },
  };
}
