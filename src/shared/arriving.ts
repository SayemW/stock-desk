// What the server says of data that's on its way or can't come, for the sign in the top bar (`src/web/arriving.ts`).

/** Missing where there's nothing to say. */
export interface Arriving {
  /** The closes of the very first start; catching up after days away; full days still coming while the prices are in; no connection at all; an error, or no answer in time. */
  what: "first" | "behind" | "days" | "offline" | "refused";
  /** The day the prices are from: that of most stocks, null with none. */
  from: string | null;
  /** Measured by the pace so far, null while that says nothing. */
  minutes: number | null;
  /** When it's tried again, in ISO's form. */
  again: string | null;
  /** In stocks. */
  done: number;
  of: number;
}
