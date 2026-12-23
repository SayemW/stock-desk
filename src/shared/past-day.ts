// Which past days can be shown, by the sessions of the S&P 500.

/** Two years of sessions, which is as far back as anything over all stocks looks. */
export const KEPT = 505;
/** The 12-month rating looks this many sessions back. */
const REACH = 252;

export interface PastDay {
  day: string;
  /** The sessions beside it that can be shown; null at either end. */
  before: string | null;
  after: string | null;
  first: string;
  last: string;
}

export const isDay = (asked: string) => /^\d{4}-\d\d-\d\d$/.test(asked) && !Number.isNaN(Date.parse(asked));

/** The latest session by `asked`, among those that can be shown: the last year's, without the latest one. In words why there is none. */
export function sessionBy(asked: string, sessions: readonly string[]): PastDay | string {
  // The index is stored from its beginning, the stocks only for so long.
  const shown = sessions.slice(-KEPT).slice(REACH, -1), at = shown.findLastIndex((day) => day <= asked);
  if (!shown.length) return "There aren't enough prices stored to go back";
  if (at < 0) return `Days before ${shown[0]} can't be shown: a year of prices before them is needed`;
  return { day: shown[at]!, before: shown[at - 1] ?? null, after: shown[at + 1] ?? null, first: shown[0]!, last: shown.at(-1)! };
}
