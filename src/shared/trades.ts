// The open stock's trades while the market is open, on top of what the server last said of its day.
import { newYork } from "./calendar.ts";
import { phaseAt, type Today } from "./live.ts";

/** `at` is in ms, `day` the day of it in New York. */
export interface Trade { symbol: string; price: number; at: number; day: string; /** The close before, where it came with the trade. */ before?: number }

/** A trade so far from the last price, as a part of it, only counts once the next one says about the same. */
const ODD = 0.05, ABOUT = 0.01;
/** So long after it one that was far off is still remembered, in ms. */
const DOUBTED = 60_000;
/** Clocks differ a little. One from further ahead is a mistake. */
const AHEAD = 60_000;
/** So many are held while the server has nothing newer. */
const MOST = 2000;

const isNear = (price: number, other: number, part: number) => Math.abs(price / other - 1) <= part;

/** A trade of today's regular hours, the closing auction too; null for any other. */
export function regularTrade(symbol: string, price: number, at: number, now: number): Trade | null {
  if (!(price > 0) || at > now + AHEAD || phaseAt(at) !== "open") return null;
  const { day } = newYork(at);
  return day === newYork(now).day ? { symbol, price, at, day } : null;
}

const highest = (trades: readonly Trade[]) => trades.reduce((a, b) => (b.price > a.price ? b : a));
const lowest = (trades: readonly Trade[]) => trades.reduce((a, b) => (b.price < a.price ? b : a));

const closeOf = (today: Today | null, { symbol, day }: Trade) => (today?.symbol === symbol && today.bar.time === day ? today.bar.close : null);

/** Tells which trades count, given the last price of each stock: one that's far off waits for the next. */
export function makeDoubts() {
  const odd = new Map<string, Pick<Trade, "price" | "at">>();
  return ({ symbol, price, at }: Trade, last: number | null): boolean => {
    const doubted = odd.get(symbol), isLikely = last === null || isNear(price, last, ODD) || (!!doubted && at - doubted.at < DOUBTED && isNear(price, doubted.price, ABOUT));
    if (isLikely) odd.delete(symbol);
    else odd.set(symbol, { price, at });
    return isLikely;
  };
}

/**
 * Whether it's the first second of the regular hours. Yahoo dates all trades of the first 15 seconds or so with it, so
 * one of the same second may be newer than the answer. In any other the answer is right: at the close it has the last trade.
 */
const isOpening = (at: number) => phaseAt(at) === "open" && phaseAt(at - 1000) !== "open";

export function makeTrades() {
  let held: Trade[] = [];
  const isLikely = makeDoubts();
  return {
    /** Whether it counts. `today` is what the server last said, whatever stock that is of. */
    add(trade: Trade, today: Today | null): boolean {
      if (held[0]?.symbol !== trade.symbol) held = [];
      const last = held.at(-1), before = last?.price ?? closeOf(today, trade);
      if (last && trade.at < last.at) return false;
      if (!isLikely(trade, before)) return false;
      held.push(trade);
      if (held.length > MOST) held = [highest(held), lowest(held), ...held.slice(-MOST / 2)];
      return true;
    },
    /** The day with the trades since put on, and the same where there are none. The volume stays the server's. */
    onto(today: Today): Today {
      if (held[0]?.symbol !== today.symbol) return today;
      const from = isOpening(today.at) ? today.at : today.at + 1;
      held = held.filter(({ at, day }) => at >= from && day >= today.bar.time);
      const later = held.filter(({ day }) => day === today.bar.time), last = later.at(-1);
      if (!last) return today;
      const { bar } = today;
      return { ...today, at: last.at, bar: { ...bar, close: last.price, high: Math.max(bar.high, highest(later).price), low: Math.min(bar.low, lowest(later).price) } };
    },
  };
}
