// What the top bar's small sign goes by: whether new prices are on their way, and if not, why.

export interface Arriving {
  /**
   * "first": the closes of the very first start. "behind": catching up after days away, or with the evening's new day.
   * "days": the closes are in, and full days still come. "offline": no connection comes about. "refused": the source
   * answers with an error, or not in time.
   */
  what: "first" | "behind" | "days" | "offline" | "refused";
  /** The day the prices are from: that of most stocks. Null with none. */
  from: string | null;
  /** By the pace so far; null while that says nothing. */
  minutes: number | null;
  /** When it's tried again, with "offline" and "refused". */
  again: string | null;
  /** In stocks. */
  done: number;
  of: number;
}
