// The newest quarter as the company's own release has it, until SEC's data has it from the filing.
import type { Period } from "./types.ts";

/** The profit that a quarter's margin is of, in whole dollars. */
export const profitOf = ({ sales, margin }: Pick<Period, "sales" | "margin">): number | null =>
  (sales === null || margin == null ? null : Math.round((sales * margin) / 100));
