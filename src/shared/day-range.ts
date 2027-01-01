// In a file of its own, as the page has the short form at once and the full one later.

/**
 * So far outside the day's range may a price in the head of Yahoo's answer be: the last trade of all, at the bell, is now and then
 * some cents above or below, and Yahoo adds it to the range later. The smallest split, 21 for 20, moves it by five in a hundred.
 */
const BESIDE_RANGE = 0.02;
export const isOfRange = (price: number, high: number, low: number) => price <= high * (1 + BESIDE_RANGE) && price >= low * (1 - BESIDE_RANGE);

/**
 * So far outside the day's range may its own close or open be: on the evening itself Yahoo has some up to 5% outside, and mends it later.
 * With a price further off the range isn't that day's, or the price isn't.
 */
export const OUTSIDE = 0.1;
/** Whether the price and the range are of other shares: for hours after a split Yahoo can still have the range of the day before. */
export const isRangeOff = (price: number, high: number, low: number) => price > high * (1 + OUTSIDE) || price < low * (1 - OUTSIDE);
/** A day as it's shown: of one whose range is off nothing is known but its close. The night's store leaves such a day out (`canBe` in kept.ts). */
export const withOwnRange = <T extends { open: number; high: number; low: number; close: number }>(day: T): T =>
  (isRangeOff(day.close, day.high, day.low) ? { ...day, open: day.close, high: day.close, low: day.close } : day);
