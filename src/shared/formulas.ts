// Every rating's formula, each a function of plain numbers with its weights beside it. To change how
// something is rated, change it here: the other files only gather what goes in and rank what comes out.

// ---- From scores to ratings ----

/** The rating, 1 to 99, for a position among `count` stocks: 0 is the weakest, `count - 1` the strongest. */
export function ratingAt(position: number, count: number): number {
  return 1 + Math.round((98 * position) / (count - 1));
}

// ---- Places ----

/** How many of `sorted`, lowest first, are smaller than `value`. */
export function countBelow(sorted: ArrayLike<number>, value: number): number {
  let from = 0, to = sorted.length;
  while (from < to) {
    const middle = (from + to) >> 1;
    if (sorted[middle]! < value) from = middle + 1;
    else to = middle;
  }
  return from;
}

/** The rating, 1 to 99, of what is above `below` of the `count` ranked ones. */
export function ratingAmong(below: number, count: number): number {
  return Math.min(99, Math.floor((99 * below) / count) + 1);
}

/** A for the top fifth of the `count` ranked ones, down to E, for what is above `below` of them. */
export function fifth(below: number, count: number): string {
  return "EDCBA"[Math.min(4, Math.floor((5 * below) / count))]!;
}

/**
 * The places from 0 to 1 that something has, weighted and averaged; null with none. A missing one
 * is left out, or stands where `missing` says.
 */
export function placesScore<K extends string>(places: Record<K, number | null>, weights: Record<K, number>, missing: Partial<Record<K, number>> = {}): number | null {
  const parts = Object.keys(weights) as K[];
  if (parts.every((part) => places[part] === null)) return null;
  let sum = 0, weight = 0;
  for (const part of parts) {
    const place = places[part] ?? missing[part];
    if (place === undefined) continue;
    sum += weights[part] * place;
    weight += weights[part];
  }
  return sum / weight;
}

// ---- Relative strength ----

/** Periods in trading days, and what the place on each one's change counts. */
export type Weighted = readonly (readonly [sessions: number, weight: number])[];

export const STRENGTH = {
  months3: [[1, 1], [2, 1], [3, 1], [5, 1], [8, 2], [13, 3], [21, 5], [34, 6], [55, 8], [65, 12]],
  months6: [
    [1, 2], [2, 2], [3, 2], [5, 2], [8, 2], [13, 2], [21, 3], [25, 1], [30, 2], [35, 3],
    [45, 3], [50, 4], [55, 3], [60, 5], [70, 5], [80, 4], [90, 4], [100, 12], [130, 20],
  ],
  months12: [[65, 2], [130, 1], [195, 1], [251, 1]],
} as const satisfies Record<string, Weighted>;

/**
 * The companies that are ranked: worth so much some sessions ago (a younger stock at its first close), as
 * one that has crashed since still counts. Without a share count it's by the dollars traded a day. Places
 * on each change are only among those that have traded for `sessions` days.
 */
export const RANKED = { marketValue: 35e6, before: 84, sessions: 251, dollarsADay: 50_000 };
/** A company worth less, or a stock that hasn't traded for this many days, shows no strength rating. */
export const SHOWN = { marketValue: 16e6, sessions: 21 };

// ---- Earnings ----

/** Growth a year, as a share, over `span` years from an amount above 0; all of it lost if none is left. */
export function yearlyRate(then: number, now: number, span: number): number {
  return now > 0 ? (now / then) ** (1 / span) - 1 : -1;
}

/**
 * Whether the earnings rating goes by a company's adjusted earnings where there are some. Off until
 * they have been read for all companies and the ratings compared: with some only, the others would lose
 * by it.
 */
export const ADJUSTED = false;

/**
 * Whether a company's newest quarter is taken from its own results release until SEC's data has it. Off until
 * the releases of all companies have been compared with the filings after them.
 */
export const RELEASED = false;

/**
 * What a company's place on each figure counts: the changes from a year before of the latest three
 * quarters, the growth a year over three and five years, and how steady its earnings are.
 */
export const EARNINGS_WEIGHTS = { latest: 5, before: 4, earlier: 2, years3: 5, years5: 1, steady: 2 };
/**
 * Where a company without a figure stands on it, from 0 to 1. Those not named are left out. Growth
 * over three years is missing after a loss or a short record: left out, two strong quarters would
 * put such a company at the top.
 */
export const EARNINGS_MISSING: Partial<typeof EARNINGS_WEIGHTS> = { years3: 0.1 };

const average = (list: readonly number[]) => list.reduce((sum, x) => sum + x, 0) / list.length;

/**
 * How far a company's four-quarter EPS strays from a straight line through it, as a share of its
 * usual size: smaller is steadier. Null with under five such totals, or none but losses.
 */
export function unsteadinessOf(totals: readonly number[]): number | null {
  const n = totals.length;
  if (n < 5 || totals.every((t) => t <= 0)) return null;
  const middle = (n - 1) / 2, level = average(totals);
  const slope = totals.reduce((sum, t, i) => sum + (i - middle) * (t - level), 0) / totals.reduce((sum, _, i) => sum + (i - middle) ** 2, 0);
  const strays = Math.sqrt(totals.reduce((sum, t, i) => sum + (t - level - slope * (i - middle)) ** 2, 0) / n);
  const size = average(totals.map(Math.abs));
  return size ? strays / size : null;
}

// ---- Business quality ----

/**
 * The same for the business: return on equity in the latest year and as a five-year mean, the
 * after-tax margin and the change in sales as means of the last four quarters, the change in sales
 * of the latest fiscal year, and the growth of sales a year over three and five years.
 */
export const BUSINESS_WEIGHTS = { roe: 3, roe5: 1, margin: 3, salesQuarters: 2, salesYear: 1, sales3: 1, sales5: 1 };

// ---- Industry groups ----

/** How many sessions the return of a group, and of a stock beside its group, goes back: 6 months. */
export const GROUP_SESSIONS = 126;
/** A group's letter, by the part of all groups that rank no lower than it. */
const GROUP_LETTERS: [upTo: number, letter: string][] = [
  [0.07, "A+"], [0.21, "A"], [0.28, "A-"], [0.34, "B+"], [0.48, "B"], [0.55, "B-"],
  [0.61, "C+"], [0.68, "C"], [0.71, "C-"], [0.74, "D+"], [0.81, "D"], [0.85, "D-"],
];

export function groupLetter(rank: number, of: number): string {
  return GROUP_LETTERS.find(([upTo]) => rank / of <= upTo)?.[1] ?? "E";
}

/** Groups are ranked strongest first, whereas a higher rating is stronger. */
export function groupRating(rank: number, of: number): number | null {
  if (!Number.isInteger(of) || of < 2 || !Number.isFinite(rank) || rank < 1 || rank > of) return null;
  return ratingAt(of - rank, of);
}

// ---- Buying and selling ----

export interface PressureDay {
  high: number;
  low: number;
  close: number;
  volume: number;
  /** The close of the day before. */
  before: number;
}

/** Lengths of the averages, in days, and what one day may count at most. */
const PRESSURE = { place: 0.7, days: 42, most: 5, volumeDays: 20, mostVolume: 6, smooth: 2 };
/** The line is measured against its own last year, without a stock's first days, when its averages have next to nothing in them. */
const PRESSURE_YEAR = { days: 260, settle: 10 };

/** An exponential average from the first value on, each taken with the weights there are so far. */
function fade(days: number) {
  const keep = 1 - 2 / (days + 1);
  let sum = 0, weights = 0;
  return (value: number) => {
    sum = value + keep * sum;
    weights = 1 + keep * weights;
    return sum / weights;
  };
}

/**
 * Each day's move from the close before, and where in its range it closed, against what is usual for
 * the stock; more on heavy volume. Smoothed over about two months, the latest is set against the past
 * year: 0 is the stock's own mean, 1 a standard deviation above. Oldest first, as many days as there
 * are; null for too few, and where the line never moves.
 */
export function pressureScore(days: readonly PressureDay[]): number | null {
  const usualMove = fade(PRESSURE.days), usualVolume = fade(PRESSURE.volumeDays), slow = fade(PRESSURE.days), smooth = fade(PRESSURE.smooth);
  const line = days.map(({ high, low, close, volume, before }) => {
    const move = (close - before + PRESSURE.place * (2 * close - high - low)) / before;
    const usual = usualMove(Math.abs(move)), traded = usualVolume(volume);
    const held = usual ? Math.max(-PRESSURE.most, Math.min(PRESSURE.most, move / usual)) : 0;
    return smooth(slow(held * Math.cbrt(traded ? Math.min(PRESSURE.mostVolume, volume / traded) : 0)));
  });
  const year = line.slice(PRESSURE_YEAR.settle).slice(-PRESSURE_YEAR.days);
  if (!year.length) return null;
  const mean = year.reduce((sum, x) => sum + x, 0) / year.length;
  const deviation = Math.sqrt(year.reduce((sum, x) => sum + (x - mean) ** 2, 0) / year.length);
  // Days all alike leave only what rounding does.
  return deviation > 1e-9 ? (year.at(-1)! - mean) / deviation : null;
}

/** The score each letter starts at. */
const PRESSURE_LETTERS: [from: number, letter: string][] = [
  [1.35, "A+"], [0.9, "A"], [0.75, "A-"], [0.6, "B+"], [0.4, "B"], [0.25, "B-"],
  [0.15, "C+"], [0, "C"], [-0.1, "C-"], [-0.2, "D+"], [-0.55, "D"], [-0.7, "D-"],
];
/** With no more daily bars than this, a year to compare with isn't there yet, and C is the best. */
const YOUNG = { bars: 360, best: 0 };

/** `bars`: how many daily bars the stock has. */
export function pressureLetter(score: number, bars = Infinity): string {
  const counted = bars > YOUNG.bars ? score : Math.min(YOUNG.best, score);
  return PRESSURE_LETTERS.find(([from]) => counted >= from)?.[1] ?? "E";
}

// ---- Combined ----

export interface Components {
  /** 1 to 99, over 12 months. */
  strength: number;
  /** 1 to 99. */
  earnings: number;
  /** A letter from A+ to E; null where the stock has none. */
  buying: string | null;
  /** A letter from A to E, or null. */
  quality: string | null;
  /** The group's rank, 1 being the strongest of `of`; null for a stock in no ranked group. */
  industry: { rank: number; of: number } | null;
  /** How far the price is from its highest in 52 weeks, as a share: -0.1 for 10% below. */
  offHigh: number;
}

/** What each one counts, once it is put on a scale from 0 to 1. */
export const COMBINED_WEIGHTS = { earnings: 0.84, strength: 1, buying: 0.34, quality: 0.275, industry: 0.4, offHigh: 0.145 };
/** Where a stock without a letter or a group stands: in the middle. */
const MISSING = 0.5;

/** Where a letter is among `letters`, best first: 1 for the best, 0 for the last. */
const letterScale = (letter: string | null, letters: readonly string[]) =>
  (letter === null ? MISSING : 1 - letters.indexOf(letter) / (letters.length - 1));
const BUYING = [...PRESSURE_LETTERS.map(([, letter]) => letter), "E"];

/** The sum that stocks are ranked by for the combined rating. */
export function combinedScore({ strength, earnings, buying, quality, industry, offHigh }: Components): number {
  return COMBINED_WEIGHTS.earnings * (earnings / 100) + COMBINED_WEIGHTS.strength * (strength / 100) +
    COMBINED_WEIGHTS.buying * letterScale(buying, BUYING) + COMBINED_WEIGHTS.quality * letterScale(quality, [..."ABCDE"]) +
    COMBINED_WEIGHTS.industry * (industry ? (industry.of + 1 - industry.rank) / industry.of : MISSING) +
    COMBINED_WEIGHTS.offHigh * offHigh;
}
