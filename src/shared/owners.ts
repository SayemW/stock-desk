// Which funds hold a stock, as SEC's Form N-PORT has it, and what the panel makes of it.
import { daysAfter } from "./periods.ts";
import type { ShareCount, Split } from "./types.ts";

/** The release that has the file, always the same one. */
export const OWNERS_TAG = "owners";
/** How many quarters it has, at most. */
export const QUARTERS = 8;

/** A fund's name, the month its reports are of, its shares by quarter, newest first, and the stock's part of the fund in percent. */
export type FundHolding = [name: string, month: number, shares: number[], percent: number];

/** Of one stock, by quarter, newest first; null where no fund had it. Shares are those of the time. */
export interface StockOwners {
  funds: (number | null)[];
  /** All funds' together: of reports a month before the quarter's end, of its end, and a month after. */
  shares: ([number, number, number] | null)[];
  largest: FundHolding[];
}
export interface OwnerFile {
  /** The days, newest first, and how many funds reported. */
  quarters: { day: string; funds: number }[];
  stocks: Record<string, StockOwners>;
}

export interface OwnersShown {
  quarters: { day: string; funds: number | null; all: number; /** Of the company, in percent. */ held: number | null }[];
  /** `shares` newest first, on today's share count. */
  largest: { name: string; percent: number; shares: number[] }[];
}

/** Shares of a day as today's: a report of one month can be before a split and that of another after it. */
function onToday(day: string, month: number, splits: readonly Split[]): number {
  const [year, of] = day.split("-").map(Number) as [number, number];
  const reported = new Date(Date.UTC(year, of + month, 0)).toISOString().slice(0, 10);
  return splits.filter((s) => s.date > reported).reduce((by, s) => by * s.ratio, 1);
}

const APART = 1.1;
/**
 * The company's count in the report filed nearest to a day, if that's within half a year. Where the reports before and
 * after the day differ more than this, none: with shares given out for another company, either may be far from that day's.
 */
export function countAt(day: string, counts: readonly ShareCount[]): number | null {
  const away = (c: ShareCount) => Math.abs(Date.parse(c.from) - Date.parse(day));
  const near = counts.filter((c) => c.shares > 0 && c.from >= daysAfter(day, -183) && c.from <= daysAfter(day, 183)).sort((a, b) => away(a) - away(b));
  const before = near.find((c) => c.from <= day)?.shares, after = near.find((c) => c.from > day)?.shares;
  if (before && after && Math.max(before, after) > APART * Math.min(before, after)) return null;
  return near[0]?.shares ?? null;
}

/** One listing of a company: a class of its shares. `counts` are on today's shares. */
export interface Listing { stock: StockOwners; splits: readonly Split[]; counts: readonly ShareCount[] }

/** What part of a company a listing's shares in funds are; null where that can't be told. */
function part({ stock, splits, counts }: Listing, day: string, quarter: number): number | null {
  const shares = stock.shares[quarter], count = countAt(day, counts);
  return shares && count ? shares.reduce((sum, n, i) => sum + n * onToday(day, i - 1, splits), 0) / count : null;
}

/** For the first of a company's listings; the others only add to the part of the company that funds hold. */
export function ownersShown(quarters: OwnerFile["quarters"], listings: readonly [Listing, ...Listing[]]): OwnersShown {
  const [{ stock, splits }] = listings;
  return {
    quarters: quarters.map(({ day, funds: all }, i) => {
      const parts = listings.map((l) => part(l, day, i));
      const held = parts.includes(null) ? null : parts.reduce<number>((sum, x) => sum + x!, 0) * 100;
      // More than all: the count is of something else than what the funds have.
      return { day, funds: stock.funds[i] ?? null, all, held: held !== null && held <= 100 ? held : null };
    }),
    largest: stock.largest.map(([name, month, shares, percent]) => ({
      name, percent, shares: shares.map((n, i) => Math.round(n * onToday(quarters[i]!.day, month, splits))),
    })),
  };
}
