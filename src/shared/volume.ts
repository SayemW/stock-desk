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

/**
 * Yahoo cuts a split of odd shares to three digits, 1:3.737367 to 267:1000, some hours after its first day, and has all older
 * prices by that. On that day it can also come to name another close for the day before, 21.30 for 1.05 times 20. Two ratios so
 * near to each other are the same split, and two closes the same close: of 2,014 splits three are so near to a whole number without being it.
 */
export const isNearly = (one: number, other: number) => Math.abs(one / other - 1) < 0.02;
