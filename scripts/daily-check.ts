// Whether a day's download is whole enough to publish.
export interface DayFacts {
  /** The session that was to be downloaded, and the last day the S&P 500 has. */
  session: string;
  indexDay: string | null;
  symbols: number;
  prices: Counts;
  companies: Counts;
  /** Of the companies that file quarterly reports: how many have each figure for a recent quarter, the newest they have. */
  newest: Newest;
  /** Of the stocks with prices: how many reach the session, and how many hold a day still trading. */
  upToDate: number;
  partial: number;
  /** Stocks with a combined rating. */
  rated: number;
}
interface Counts { ok: number; none: number; failed: number }
export interface Newest {
  companies: number;
  eps: number;
  sales: number;
  /** Those with a newer report that SEC's data doesn't have yet: such a quarter is there, and empty. */
  waiting: number;
}

/** A few stocks fail on any day, and a few don't trade; more than this and something is wrong. */
const MAX_FAILED = 0.005;
/**
 * On the evening itself Yahoo has no price for those that didn't trade; it fills the day in later. On 22 and 23 December 2026 that
 * left 97.4 and 97.1% with one, and on a half day it's fewer. Where Yahoo itself is behind, it's most stocks that lack the day.
 */
const MIN_UP_TO_DATE = 0.94;
const MIN_PRICED = 0.95;
const MIN_COMPANIES = 0.7;
const MIN_RATED = 0.5;
/**
 * It's 91 to 96% and 86 to 90% over the year, lowest from 19 April to mid-May: a September quarter is too old then,
 * and some have no earnings for the one after it. Far fewer, and companies or SEC give a line of the reports another
 * name, which nothing else would tell: such a company still has figures, only no new ones.
 */
const MIN_NEWEST = { eps: 0.88, sales: 0.82 };

function coverage(what: string, { ok, none, failed }: Counts, symbols: number, least: number): string[] {
  const problems = [];
  if (ok + none + failed < symbols) problems.push(`${what}: ${symbols - ok - none - failed} of ${symbols} stocks weren't reached`);
  if (failed > symbols * MAX_FAILED) problems.push(`${what}: ${failed} of ${symbols} stocks failed`);
  if (ok < symbols * least) problems.push(`${what}: only ${ok} of ${symbols} stocks have any`);
  return problems;
}

/** What is wrong with it, for the log; empty when it can be published. */
export function problems(day: DayFacts): string[] {
  const found = [
    ...coverage("Prices", day.prices, day.symbols, MIN_PRICED),
    ...coverage("Company figures", day.companies, day.symbols, MIN_COMPANIES),
  ];
  if (day.symbols < 3000) found.push(`Only ${day.symbols} stocks are listed`);
  if (day.indexDay !== day.session) found.push(`The S&P 500 ends on ${day.indexDay}, not ${day.session}`);
  if (day.partial > 0) found.push(`${day.partial} stocks hold a day that was still trading`);
  if (day.upToDate < day.prices.ok * MIN_UP_TO_DATE) found.push(`Only ${day.upToDate} of ${day.prices.ok} stocks have prices for ${day.session}`);
  if (day.rated < day.companies.ok * MIN_RATED) found.push(`Only ${day.rated} of ${day.companies.ok} companies got a combined rating`);
  for (const [figure, name] of [["eps", "earnings"], ["sales", "sales"]] as const) {
    const { companies, [figure]: known } = day.newest;
    if (known < companies * MIN_NEWEST[figure]) found.push(`Only ${known} of ${companies} companies have ${name} for a recent quarter; a line in their reports may have another name now`);
  }
  return found;
}
