// The earnings rating: how fast, and how lastingly, a company's earnings per share have grown.
import type { Company, Period } from "./types.ts";

const DAY = 86_400_000;
const days = (from: string, to: string) => (Date.parse(to) - Date.parse(from)) / DAY;

/** How much each growth counts, among those a company has. */
export const WEIGHTS = { latest: 2, before: 1, years: 2 };
/**
 * Where a company stands on the yearly rate when it has none (too short a record, or a loss at the
 * start): in the lower part, since lasting growth hasn't been shown. Leaving the rate out instead
 * let a couple of strong quarters put such a company at the top.
 */
export const NO_YEARS = 1 / 3;
/** What a loss over the last year leaves of the score. */
export const LOSS = 0.5;

type Part = keyof typeof WEIGHTS;

export interface Growth {
  /** Change from a year before as a share of its size, so that it is defined after a loss too. */
  latest: number | null;
  before: number | null;
  /**
   * Yearly rate over three years, or two where that's all there is: the latest four quarters against
   * the same four then, or fiscal years where the quarters don't allow it.
   */
  years: number | null;
  losing: boolean;
}

/** The period ending about `ago` days before `end` that has earnings. */
function earlier(list: Period[], end: string, ago: number, leeway: number) {
  return list.find((p) => p.eps !== null && Math.abs(days(p.end, end) - ago) <= leeway);
}

function change(now: Period, then: Period | undefined): number | null {
  if (!then || then.eps === null || then.eps === 0) return null;
  return (now.eps! - then.eps) / Math.abs(then.eps);
}

/** A company's growth figures, or why it can't be rated. */
export function earningsGrowth({ quarters, years, trailing }: Pick<Company, "quarters" | "years" | "trailing">, asOf: string): Growth | string {
  const recent = (p: Period | undefined, limit: number) => p && days(p.end, asOf) >= 0 && days(p.end, asOf) <= limit;
  const reported = quarters.filter((p) => p.eps !== null);
  const last = reported.at(-1);
  const annual = years.filter((p) => p.eps !== null);
  const year = recent(annual.at(-1), 550) ? annual.at(-1)! : undefined;
  if (!last) return annual.length ? "it files earnings per share only by the year" : "no earnings per share for it in SEC's data";
  if (!recent(last, 200)) return "its latest quarter with earnings per share is over 200 days old";

  const previous = earlier(reported, last.end, 91, 25);
  const base = year && (earlier(annual, year.end, 1096, 40) ?? earlier(annual, year.end, 731, 30));
  let rate: number | null = null;
  const yearly = (then: number, now: number, span: number) => (now > 0 ? (now / then) ** (1 / span) - 1 : -1);
  const four = trailing?.eps;
  if (four && days(four.end, asOf) >= 0 && days(four.end, asOf) <= 200) {
    if (four.then > 0) rate = yearly(four.then, four.now, four.years);
  } else if (year && base && base.eps! > 0) {
    rate = yearly(base.eps!, year.eps!, Math.round(days(base.end, year.end) / 365));
  }
  const latest = change(last, earlier(reported, last.end, 365, 20));
  const before = previous ? change(previous, earlier(reported, previous.end, 365, 20)) : null;
  if (latest === null && before === null && rate === null) return "there are no earlier earnings to compare with";
  const fourQuarters = reported.filter((p) => days(p.end, last.end) < 300);
  const total = fourQuarters.length === 4 ? fourQuarters.reduce((sum, p) => sum + p.eps!, 0) : (year ?? last).eps!;
  return {
    latest,
    before,
    years: rate,
    losing: total <= 0,
  };
}

/** Each value's place among all of them, from 0 (lowest) to 1; ties share the middle. */
function places(values: [string, number][]): Map<string, number> {
  const sorted = [...values].sort((a, b) => a[1] - b[1]);
  const result = new Map<string, number>();
  for (let i = 0; i < sorted.length; ) {
    let end = i + 1;
    while (end < sorted.length && sorted[end]![1] === sorted[i]![1]) end++;
    const middle = sorted.length > 1 ? (i + end - 1) / 2 / (sorted.length - 1) : 0.5;
    for (; i < end; i++) result.set(sorted[i]![0], middle);
  }
  return result;
}

/**
 * A score for each company that can be rated, to be ranked: the weighted mean of where each of its
 * growth figures stands among all companies', cut where the last year was a loss.
 */
export function earningsScores(companies: readonly Company[], asOf: string) {
  const growth = new Map<string, Growth>();
  const unrated = new Map<string, string>();
  for (const company of companies) {
    const found = earningsGrowth(company, asOf);
    if (typeof found === "string") unrated.set(company.symbol, found);
    else growth.set(company.symbol, found);
  }
  const parts = Object.keys(WEIGHTS) as Part[];
  const standing = Object.fromEntries(
    parts.map((part) => [part, places([...growth].flatMap(([s, g]) => (g[part] === null ? [] : [[s, g[part]] as [string, number]])))]),
  ) as Record<Part, Map<string, number>>;
  const scores = new Map<string, number>();
  for (const [symbol, g] of growth) {
    const have = parts.filter((part) => g[part] !== null || part === "years");
    const weight = have.reduce((sum, part) => sum + WEIGHTS[part], 0);
    const mean = have.reduce((sum, part) => sum + WEIGHTS[part] * (standing[part].get(symbol) ?? NO_YEARS), 0) / weight;
    scores.set(symbol, g.losing ? mean * LOSS : mean);
  }
  return { scores, unrated };
}
