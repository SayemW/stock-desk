// A company's numbers beside its quarters: what it's valued at, how it has grown and what it owes.
import { yearlyRate } from "./formulas.ts";
import { daysBetween, hasFigures, isRecent, onSameShares, settled } from "./periods.ts";
import { alike, earnedIn, hasAdjusted, officialOnly, restsOnEstimates, yearBeforeEps } from "./shown-eps.ts";
import type { Bar, Company, History, Period, YahooCount } from "./types.ts";

export interface CompanyNumbers {
  /** What cash from operations and debt are in, like "EUR"; absent for US dollars. */
  currency?: string;
  marketValue: number | null;
  shares: number | null;
  /** The day the number of shares is from: when the report that says so was filed, or Yahoo's own. */
  sharesDay?: { day: string; isYahoo?: true };
  /** The price over the last four quarters' earnings per share; null without a profit. */
  priceEarnings: number | null;
  /** The market value over the last four quarters' sales. */
  priceSales: number | null;
  /** Percent a year over three years: the latest four quarters against the same four then. */
  epsGrowth: number | null;
  salesGrowth: number | null;
  /** Which of those two had to be worked out from fiscal years instead. */
  byYear: { eps: boolean; sales: boolean };
  /** Of the fiscal years that can be compared, how many had higher EPS than the one before. */
  yearsUp: { up: number; of: number } | null;
  /** The last fiscal year's, as percents of sales. */
  grossMargin: number | null;
  operatingMargin: number | null;
  /** Of the latest quarter, or of the last fiscal year where `isYearMargin` says so. The other two are always of that year. */
  netMargin: number | null;
  isYearMargin?: true;
  returnOnEquity: number | null;
  operatingCashFlow: number | null;
  longTermDebt: number | null;
  debtToEquity: number | null;
  /** How far the stock has moved for each 1% the S&P 500 moved, from daily changes over two years. */
  beta: number | null;
  /** The P/E rests on estimated earnings per share. */
  epsEstimated: boolean;
  /** Those that rest on the company's adjusted earnings, as they are by the official ones; missing where none does. */
  official?: Partial<EpsNumbers>;
  /** Dividends of the last year as a percent of the price; 0 where none were paid. */
  dividendYield: number | null;
}

/** What is worked out from earnings per share. */
export type EpsNumbers = Pick<CompanyNumbers, "priceEarnings" | "epsGrowth" | "yearsUp">;

export function beta(bars: readonly Bar[], index: readonly Bar[]): number | null {
  const prices = new Map(bars.map((b) => [b.time, b.close]));
  const pairs: [number, number][] = [];
  const days = index.slice(-505);
  for (let i = 1; i < days.length; i++) {
    const before = prices.get(days[i - 1]!.time), now = prices.get(days[i]!.time);
    if (before && now) pairs.push([now / before - 1, days[i]!.close / days[i - 1]!.close - 1]);
  }
  // Less than a year says too little.
  if (pairs.length < 250) return null;
  const mean = (k: 0 | 1) => pairs.reduce((sum, p) => sum + p[k], 0) / pairs.length;
  const stock = mean(0), market = mean(1);
  const together = pairs.reduce((sum, [s, m]) => sum + (s - stock) * (m - market), 0);
  const alone = pairs.reduce((sum, [, m]) => sum + (m - market) ** 2, 0);
  return alone ? together / alone : null;
}

type Figure = "eps" | "sales";

const percentOf = (part: number | null | undefined, whole: number | null | undefined) =>
  part != null && whole != null && whole > 0 ? (100 * part) / whole : null;

/** What `part` is of an amount that has to be above 0 to say anything. */
const over = (part: number | null, whole: number | null) => (part !== null && whole !== null && whole > 0 ? part / whole : null);

/** Four quarters' total; null unless they are in a row and the last one is recent, as otherwise their sum isn't a year's. */
function lastFour({ quarters, years }: Pick<Company, "quarters" | "years">, today: number) {
  const four = alike(quarters.slice(-4));
  const inARow = four.length === 4 && isRecent(four[3]!.end, today, 200) && daysBetween(four[0]!.end, four[3]!.end) < 300;
  return (key: Figure) => (inARow && four.every((q) => q[key] !== null && (key === "sales" || onSameShares(q, four[3]!))) ? settled(key === "eps" ? earnedIn(four, years) : four.reduce((total, q) => total + q.sales!, 0)) : null);
}

/** Percent a year over three years, and whether it had to be worked out from fiscal years. */
function threeYearGrowth(company: Company, year: Period | null, today: number) {
  const then = year && company.years.find((y) => hasFigures(y) && Math.abs(daysBetween(y.end, year.end) - 3 * 365) < 45);
  const both = (key: Figure) => alike(then && year && (key === "sales" || onSameShares(then, year)) ? [then, year] : []);
  return (key: Figure) => {
    const found = company.trailing?.[key];
    const quarterly = found?.years === 3 && isRecent(found.end, today, 200) ? found : null;
    const [first, last] = both(key);
    const now = quarterly ? settled(quarterly.now) : last?.[key], before = quarterly ? settled(quarterly.then) : first?.[key];
    return {
      rate: now != null && before != null && now > 0 && before > 0 ? 100 * yearlyRate(before, now, 3) : null,
      byYear: !quarterly,
    };
  };
}

/** Compares only years next to each other: a missing one isn't bridged. */
function yearsUp(years: readonly Period[]): CompanyNumbers["yearsUp"] {
  const compared = years.slice(1).flatMap((y, i) => {
    const before = years[i]!, then = yearBeforeEps(y, before);
    const apart = Math.abs(daysBetween(before.end, y.end) - 365);
    return y.eps === null || then === null || apart > 45 ? [] : [y.eps > then];
  });
  return compared.length ? { up: compared.filter(Boolean).length, of: compared.length } : null;
}

const NO_YEAR = { netIncome: null, grossProfit: null, operatingIncome: null, equity: null, operatingCashFlow: null, longTermDebt: null };

/** What the last fiscal year's figures give; nothing without a recent one. */
function yearFigures(company: Company, year: Period | null) {
  const annual = year ? company.annual : NO_YEAR, sales = year && year.sales;
  return {
    grossMargin: percentOf(annual.grossProfit, sales),
    operatingMargin: percentOf(annual.operatingIncome, sales),
    returnOnEquity: percentOf(annual.netIncome, annual.equity),
    operatingCashFlow: annual.operatingCashFlow,
    longTermDebt: annual.longTermDebt,
    debtToEquity: over(annual.longTermDebt, annual.equity),
  };
}

/** After tax: the latest quarter's, and the last fiscal year's where there's no recent one, as for many from abroad, or its sales or
    profit are missing. One without sales has no margin: the year's would hide that. */
function netMargin({ quarters, annual }: Company, year: Period | null, today: number): Pick<CompanyNumbers, "netMargin" | "isYearMargin"> {
  const latest = quarters.at(-1);
  if (latest && isRecent(latest.end, today, 200)) {
    if (latest.margin != null) return { netMargin: latest.margin };
    if (latest.sales != null && latest.sales <= 0) return { netMargin: null };
  }
  const ofYear = year && percentOf(annual.netIncome, year.sales);
  return ofYear === null ? { netMargin: null } : { netMargin: ofYear, isYearMargin: true };
}

/** The year ends where the dividends are known to: after it one could be missing while the one of a year before has gone. */
function dividendYield({ dividends, eventsUntil }: History, price: number | null, today: number): number | null {
  if (!dividends || !price) return null;
  const until = eventsUntil ? Math.min(today, Date.parse(eventsUntil)) : today;
  const paid = dividends.filter((d) => isRecent(d.date, until, 365)).reduce((total, d) => total + d.amount, 0);
  return (100 * paid) / price;
}

/** The latest fiscal year with figures, unless it's too long ago. */
function lastYear(company: Company, today: number): Period | null {
  const last = company.years.findLast(hasFigures);
  return last && isRecent(last.end, today, 550) ? last : null;
}

function epsNumbers(company: Company, price: number | null, today: number): EpsNumbers {
  return {
    priceEarnings: over(price || null, lastFour(company, today)("eps")),
    epsGrowth: threeYearGrowth(company, lastYear(company, today), today)("eps").rate,
    // The last three changes: more years are kept, for growth over five.
    yearsUp: yearsUp(company.years.slice(-4)),
  };
}

/** Those of the numbers that official earnings would make different. */
function officialNumbers(company: Company, price: number | null, today: number): Pick<CompanyNumbers, "official"> {
  if (!hasAdjusted(company)) return {};
  const shown = epsNumbers(company, price, today), official = epsNumbers(officialOnly(company), price, today);
  const other = Object.entries(official).filter(([key, value]) => JSON.stringify(value) !== JSON.stringify(shown[key as keyof EpsNumbers]));
  return other.length ? { official: Object.fromEntries(other) } : {};
}

/**
 * `receipt` withholds what needs the price and the share count to be of the same thing. A company that
 * reports in another currency has nothing that sets the price, in dollars, against its figures.
 */
export function companyNumbers(company: Company, history: History, index: readonly Bar[], receipt: boolean, today = Date.now()): CompanyNumbers {
  const price = history.bars.at(-1)?.close ?? null;
  const shares = receipt ? null : company.shares;
  const marketValue = shares && price ? shares * price : null;
  const total = lastFour(company, today);
  const year = lastYear(company, today);
  const growth = threeYearGrowth(company, year, today);
  const eps = growth("eps"), sales = growth("sales"), priced = receipt || company.currency ? null : price;
  return {
    ...(company.currency && { currency: company.currency }),
    marketValue,
    shares,
    epsEstimated: restsOnEstimates(officialOnly(company).quarters),
    ...epsNumbers(company, priced, today),
    ...officialNumbers(company, priced, today),
    priceSales: company.currency ? null : over(marketValue, total("sales")),
    salesGrowth: sales.rate,
    byYear: { eps: eps.byYear, sales: sales.byYear },
    ...yearFigures(company, year),
    ...netMargin(company, year, today),
    beta: beta(history.bars, index),
    dividendYield: dividendYield(history, price, today),
  };
}

/** With the day that the number of shares is from: companies issue shares between two reports, and only the next one says so. */
export function withSharesDay(numbers: CompanyNumbers, { counts }: Pick<Company, "counts">, yahoo: YahooCount | null | undefined): CompanyNumbers {
  const { shares } = numbers, last = counts?.at(-1);
  if (shares === null) return numbers;
  if (last?.shares === shares) return { ...numbers, sharesDay: { day: last.from } };
  return yahoo?.shares === shares ? { ...numbers, sharesDay: { day: yahoo.day, isYahoo: true } } : numbers;
}
