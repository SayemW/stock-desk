// What the earnings rating is worked out from: how fast, and how lastingly, a company's EPS has grown.
import { EARNINGS_WEIGHTS, earningsScore, yearlyRate, type EarningsPart } from "./formulas.ts";
import { daysBetween, isRecent } from "./periods.ts";
import { positions } from "./ratings.ts";
import type { Company, Period } from "./types.ts";

type Figures = Pick<Company, "quarters" | "years" | "trailing">;
/** A period that has earnings. */
type Reported = Period & { eps: number };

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

const reported = (list: readonly Period[]) => list.filter((p): p is Reported => p.eps !== null);

/** The period ending about `ago` days before `end`. */
function earlier(list: readonly Reported[], end: string, ago: number, leeway: number) {
  return list.find((p) => Math.abs(daysBetween(p.end, end) - ago) <= leeway);
}

function changeOverYear(quarters: readonly Reported[], now: Reported | undefined): number | null {
  if (!now) return null;
  const then = earlier(quarters, now.end, 365, 20);
  return then?.eps ? (now.eps - then.eps) / Math.abs(then.eps) : null;
}

function rateOverYears(years: readonly Reported[], year: Reported | undefined, trailing: Figures["trailing"], today: number): number | null {
  const four = trailing?.eps;
  if (four && isRecent(four.end, today, 200)) return four.then > 0 ? yearlyRate(four.then, four.now, four.years) : null;
  const base = year && (earlier(years, year.end, 1096, 40) ?? earlier(years, year.end, 731, 30));
  return base && base.eps > 0 ? yearlyRate(base.eps, year.eps, Math.round(daysBetween(base.end, year.end) / 365)) : null;
}

/** Earnings over the last four quarters, or the closest there is to them. */
function lastYear(quarters: readonly Reported[], last: Reported, year: Reported | undefined): number {
  const four = quarters.filter((p) => daysBetween(p.end, last.end) < 300);
  return four.length === 4 ? four.reduce((sum, p) => sum + p.eps, 0) : (year ?? last).eps;
}

/** A company's growth figures, or why it can't be rated. */
export function earningsGrowth(company: Figures, asOf: string): Growth | string {
  const today = Date.parse(asOf);
  const quarters = reported(company.quarters), years = reported(company.years);
  const last = quarters.at(-1);
  if (!last) return years.length ? "it files earnings per share only by the year" : "no earnings per share for it in SEC's data";
  if (!isRecent(last.end, today, 200)) return "its latest quarter with earnings per share is over 200 days old";

  const year = years.at(-1);
  const current = year && isRecent(year.end, today, 550) ? year : undefined;
  const growth = {
    latest: changeOverYear(quarters, last),
    before: changeOverYear(quarters, earlier(quarters, last.end, 91, 25)),
    years: rateOverYears(years, current, company.trailing, today),
  };
  if (Object.values(growth).every((g) => g === null)) return "there are no earlier earnings to compare with";
  return { ...growth, losing: lastYear(quarters, last, current) <= 0 };
}

/** Where each company stands on one growth, from 0 (lowest) to 1, among those that have it. */
function standings(growth: ReadonlyMap<string, Growth>, part: EarningsPart): Map<string, number> {
  const values = [...growth].flatMap(([symbol, g]) => (g[part] === null ? [] : [[symbol, g[part]] as const]));
  const last = values.length - 1;
  return new Map([...positions(values)].map(([symbol, position]) => [symbol, last ? position / last : 0.5]));
}

/** A score for each company that can be rated, to be ranked, and why the others can't. */
export function earningsScores(companies: readonly Company[], asOf: string) {
  const growth = new Map<string, Growth>();
  const unrated = new Map<string, string>();
  for (const company of companies) {
    const found = earningsGrowth(company, asOf);
    if (typeof found === "string") unrated.set(company.symbol, found);
    else growth.set(company.symbol, found);
  }
  const parts = (Object.keys(EARNINGS_WEIGHTS) as EarningsPart[]).map((part) => [part, standings(growth, part)] as const);
  const scores = new Map([...growth].map(([symbol, { losing }]) => {
    const standing = Object.fromEntries(parts.map(([part, places]) => [part, places.get(symbol) ?? null]));
    return [symbol, earningsScore(standing as Record<EarningsPart, number | null>, losing)];
  }));
  return { scores, unrated };
}
