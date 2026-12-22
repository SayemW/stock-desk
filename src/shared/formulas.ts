// Every rating's formula, each a function of plain numbers with its weights beside it. To change how
// something is rated, change it here: the other files only gather what goes in and rank what comes out.

// ---- From scores to ratings ----

/** The rating, 1 to 99, for a position among `count` stocks: 0 is the weakest, `count - 1` the strongest. */
export function ratingAt(position: number, count: number): number {
  return 1 + Math.round((98 * position) / (count - 1));
}

const LETTERS: [from: number, letter: string][] = [[81, "A"], [61, "B"], [41, "C"], [21, "D"]];

export function letter(rating: number | null): string {
  if (rating === null) return "—";
  return LETTERS.find(([from]) => rating >= from)?.[1] ?? "E";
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

// ---- Relative strength ----

/** Periods in trading days, and what the place on each one's change counts. */
export type Weighted = readonly (readonly [sessions: number, weight: number])[];

export const STRENGTH = {
  months3: [[1, 1], [2, 1], [3, 1], [5, 1], [8, 2], [13, 3], [21, 5], [34, 6], [55, 8], [65, 12]],
  months6: [
    [1, 2], [2, 2], [3, 2], [5, 2], [8, 2], [13, 2], [21, 3], [25, 1], [30, 2], [35, 3],
    [45, 3], [50, 4], [55, 3], [60, 5], [70, 5], [80, 4], [90, 4], [100, 12], [130, 20],
  ],
  months12: [[65, 2], [130, 1], [195, 1], [252, 1]],
} as const satisfies Record<string, Weighted>;

/** Only stocks at this price or more, and trading for this many days before the latest, are ranked against. */
export const RANKED = { price: 0.8, sessions: 252, dollarsADay: 5000 };
/** A company worth less, or a stock that hasn't traded for this many days, shows no strength rating. */
export const SHOWN = { marketValue: 16e6, sessions: 21 };

// ---- Earnings ----

/** Growth a year, as a share, over `span` years from an amount above 0; all of it lost if none is left. */
export function yearlyRate(then: number, now: number, span: number): number {
  return now > 0 ? (now / then) ** (1 / span) - 1 : -1;
}

/** How much each growth counts, among those a company has. */
export const EARNINGS_WEIGHTS = { latest: 2, before: 1, years: 2 };
export type EarningsPart = keyof typeof EARNINGS_WEIGHTS;
/**
 * Where a company stands on the yearly rate when it has none (too short a record, or a loss at the
 * start): in the lower part, since lasting growth hasn't been shown. Leaving the rate out instead
 * let a couple of strong quarters put such a company at the top.
 */
const NO_YEARS = 1 / 3;
/** What a loss over the last year leaves of the score. */
const LOSS = 0.5;

/** `standing` is where each growth stands among all companies', from 0 to 1; null without that growth. */
export function earningsScore(standing: Record<EarningsPart, number | null>, losing: boolean): number {
  let sum = 0, weight = 0;
  for (const part of Object.keys(EARNINGS_WEIGHTS) as EarningsPart[]) {
    const place = standing[part] ?? (part === "years" ? NO_YEARS : null);
    if (place === null) continue;
    sum += EARNINGS_WEIGHTS[part] * place;
    weight += EARNINGS_WEIGHTS[part];
  }
  const mean = sum / weight;
  return losing ? mean * LOSS : mean;
}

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

// ---- Sales, margin and return on equity ----

/** The mean of the sales, margin and return-on-equity ratings a company has; null with none. */
export function businessScore(ratings: readonly (number | null)[]): number | null {
  const have = ratings.filter((rating) => rating !== null);
  return have.length ? average(have) : null;
}

// ---- Industry groups ----

/** How many sessions a stock's return for its group goes back: 6 months. */
export const GROUP_SESSIONS = 126;
/** No stock is more than this much of its group's score, so that one company isn't the group. */
const MOST_OF_GROUP = 0.25;

/** The members' returns weighted by size, the largest cut down to `MOST_OF_GROUP` where there are enough others. */
export function groupScore(members: readonly { score: number; size?: number | null }[]): number {
  const known = members.flatMap((m) => m.size ?? []).sort((a, b) => a - b);
  // A company of unknown size counts as a middling one of its group.
  let weights = members.map((m) => m.size ?? known[known.length >> 1] ?? 1);
  // With fewer than four, a quarter each can't add up to the whole.
  const most = Math.max(MOST_OF_GROUP, 1 / members.length);
  for (;;) {
    const total = weights.reduce((sum, w) => sum + w, 0);
    if (weights.every((w) => w <= most * total * 1.000001)) {
      return members.reduce((sum, m, i) => sum + m.score * weights[i]!, 0) / total;
    }
    weights = weights.map((w) => Math.min(w, most * total));
  }
}

/** Groups are ranked strongest first, whereas a higher rating is stronger. */
export function groupRating(rank: number, of: number): number | null {
  if (!Number.isInteger(of) || of < 2 || !Number.isFinite(rank) || rank < 1 || rank > of) return null;
  return ratingAt(of - rank, of);
}

// ---- Buying and selling pressure ----

export interface PressureDay {
  high: number;
  low: number;
  close: number;
  volume: number;
  /** The change from the day before, as a share. */
  move: number;
}

/**
 * A day's volume counts up to this many times the median day's, so that one day can't decide the
 * grade: with 65 sessions no day can be more than 2 in 34 of the weight. The median, because a huge
 * day would raise an average and so its own limit.
 */
const MOST_VOLUME = 2;
const clamp = (x: number) => Math.max(-1, Math.min(1, x));

/**
 * Each day scores from -1 to +1: half for where the close sits between the low and the high, half for
 * how far it moved from the day before, against twice the stock's own typical daily move. The days
 * are averaged by their volume, as a percent; null without any volume.
 */
export function pressureScore(days: readonly PressureDay[]): number | null {
  const typical = average(days.map((d) => Math.abs(d.move)));
  const most = MOST_VOLUME * days.map((d) => d.volume).sort((a, b) => a - b)[days.length >> 1]!;
  let total = 0, balance = 0;
  for (const { high, low, close, volume, move } of days) {
    const place = high > low ? clamp((2 * close - high - low) / (high - low)) : 0;
    const size = typical ? clamp(move / (2 * typical)) : 0;
    const weight = Math.min(volume, most);
    balance += (weight * (place + size)) / 2;
    total += weight;
  }
  return total ? (100 * balance) / total : null;
}

export function pressureLetter(percent: number): string {
  if (percent >= 8) return "A";
  if (percent >= 3) return "B";
  if (percent <= -8) return "E";
  return percent <= -3 ? "D" : "C";
}

// ---- Combined ----

export interface Components {
  strength: number | null;
  earnings: number | null;
  industry: number | null;
  business: number | null;
}

/** Price strength and earnings count twice what the industry and the rest of the business do. */
export const COMBINED_WEIGHTS = { strength: 2, earnings: 2, industry: 1, business: 1 };
/** Where a company with no sales, margin or return figures stands on them. */
const NO_BUSINESS = 33;

/** The weighted sum of a stock's ratings, not rounded; null without one of the first three. */
export function combinedScore({ strength, earnings, industry, business }: Components): number | null {
  if (strength === null || earnings === null || industry === null) return null;
  return COMBINED_WEIGHTS.strength * strength + COMBINED_WEIGHTS.earnings * earnings + COMBINED_WEIGHTS.industry * industry +
    COMBINED_WEIGHTS.business * (business ?? NO_BUSINESS);
}
