// In a file of its own, as the page has the short form at once and the full one later.

/**
 * So far outside the day's range may a price in the head of Yahoo's answer be: the last trade of all, at the bell, is now and then
 * some cents above or below, and Yahoo adds it to the range later. The smallest split, 21 for 20, moves it by five in a hundred.
 */
const BESIDE_RANGE = 0.02;
export const isOfRange = (price: number, high: number, low: number) => price <= high * (1 + BESIDE_RANGE) && price >= low * (1 - BESIDE_RANGE);
