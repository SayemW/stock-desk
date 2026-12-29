// Whether a day's volume is known. Yahoo loses it now and then, as for 22 December 2026, and then it's 0.
import type { Bar } from "./types.ts";

/** The volume of a day that isn't known, whatever its range. A number, as the files and the stored days hold nothing else. */
export const NOT_KNOWN = -1;

/** A price can't move without a trade, so 0 on a day with a range means "not known", too. On a flat day nobody traded, and 0 is right. */
export const hasVolume = ({ volume, high, low }: Pick<Bar, "volume"> & Partial<Pick<Bar, "high" | "low">>) => volume > 0 || (volume === 0 && high === low);

/** In whole shares, as after a split. One that isn't known stays so. */
export const wholeShares = (volume: number) => (volume < 0 ? NOT_KNOWN : Math.round(volume));

/** For sums and drawings: nothing where it isn't known. */
export const shares = (volume: number) => Math.max(0, volume);

/**
 * A reverse split can be of odd shares, as 1000 for 266 or 1 for 3.737367. It counts where at least so many old shares make a
 * new one: nearer to 1 it may be a spin-off on the same day, and nothing else raises the older prices.
 */
export const ODD = 1.9;
