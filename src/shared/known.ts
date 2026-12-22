// The file NIGHT/known: what the check of the alerts needs of the days before, for every stock.
import type { Known } from "./alert-check.ts";

export interface KnownFile {
  /** The last session that is in it. A stock whose last day is an earlier one is left out. */
  day: string;
  /** Its last close, the means of its latest 49 and 199 closes, and its splits of the last year. */
  stocks: Record<string, [close: number, mean49: number | null, mean199: number | null, splits?: [date: string, ratio: number][]]>;
}

export function readKnown({ day, stocks }: KnownFile, symbol: string): Known | null {
  if (!Object.hasOwn(stocks, symbol)) return null;
  const [close, mean49, mean199, splits = []] = stocks[symbol]!;
  return { day, close, mean49, mean199, splits: splits.map(([date, ratio]) => ({ date, ratio })) };
}
