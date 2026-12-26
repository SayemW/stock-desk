// Whether a day's volume is known. Yahoo loses it now and then, as for 22 December 2026, and then it's 0.
import type { Bar } from "./types.ts";

/** The volume of a day that isn't known, whatever its range. A number, as the files and the stored days hold nothing else. */
export const NOT_KNOWN = -1;

/** A price can't move without a trade, so 0 on a day with a range means "not known", too. On a flat day nobody traded, and 0 is right. */
export const hasVolume = ({ volume, high, low }: Pick<Bar, "volume"> & Partial<Pick<Bar, "high" | "low">>) => volume > 0 || (volume === 0 && high === low);

/**
 * Whether the volume of a day that's over is still an early one, too low by up to a half. For hours after the close Yahoo's
 * day has just the number from the head of its answer, to the last share. The final one it gives in whole hundreds.
 */
export const isEarly = (volume: number, head: number | undefined) => volume === head && volume % 100 !== 0;

/** In whole shares, as after a split. One that isn't known stays so. */
export const wholeShares = (volume: number) => (volume < 0 ? NOT_KNOWN : Math.round(volume));

/** For sums and drawings: nothing where it isn't known. */
export const shares = (volume: number) => Math.max(0, volume);
