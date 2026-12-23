// Whether a day's volume is known. Yahoo loses it now and then, as for 22 December 2026, and then it's 0.
import type { Bar } from "./types.ts";

/** A price can't move without a trade, so 0 on a day with a range means "not known". On a flat day nobody traded, and 0 is right. */
export const hasVolume = ({ volume, high, low }: Pick<Bar, "volume"> & Partial<Pick<Bar, "high" | "low">>) => volume > 0 || high === low;
