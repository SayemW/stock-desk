// What is kept of a stock's prices from one evening to the next (scripts/history-store.ts), without anything that we put right ourselves.
import type { Bar, Split } from "./types.ts";

/** A day as Yahoo gives it. `open` is null where it came by the short answer, which lacks it. */
export type RawBar = Omit<Bar, "open" | "partial"> & { open: number | null };
/** What is kept of a stock, without anything that we put right ourselves. */
export interface RawStock {
  bars: RawBar[];
  splits: Split[];
  dividends: { date: string; amount: number }[];
  firstTrade: string | null;
  /** The session up to which it was last fetched whole. Its dividends are known up to then. */
  whole: string;
}

/** Whether a stock can have had such a day. What is kept stays, so no other gets in. Prices are kept to 0.0001. */
export const canBe = ({ open, high, low, close, volume }: RawBar): boolean =>
  [open ?? close, high, low, close, volume].every(Number.isFinite) && Math.min(open ?? close, low) >= 0.0001 && low <= close && close <= high && volume >= 0;
