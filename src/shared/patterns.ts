// Whether the page has the patterns (see bases.ts). Apart from them, as the page asks this at once and fetches them only while they're on.
/** Whether the page has the patterns at all. Off until they are found by the well-known rules; everything that shows one asks here. */
export const PATTERNS: boolean = false;
/** The measure that goes by them. While they're off, what someone saved with it is passed over and kept. */
export const PATTERN_MEASURE = "toPivot";
