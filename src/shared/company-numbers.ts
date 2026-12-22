// A company's numbers beside its quarters: what it's valued at, how it has grown and what it owes.
import { yearlyRate } from "./formulas.ts";
import { daysBetween, hasFigures, isRecent } from "./periods.ts";
import type { Bar, Company, History, Period } from "./types.ts";

export interface CompanyNumbers {
  /** What cash from operations and debt are in, like "EUR"; absent for US dollars. */
  currency?: string;
  marketValue: number | null;
  shares: number | null;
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
  netMargin: number | null;
  returnOnEquity: number | null;
  operatingCashFlow: number | null;
  longTermDebt: number | null;
  debtToEquity: number | null;
  /** How far the stock has moved for each 1% the S&P 500 moved, from daily changes over two years. */
  beta: number | null;
  /** The P/E rests on estimated earnings per share. */
  epsEstimated: boolean;
  /** Dividends of the last year as a percent of the price; 0 where none were paid. */
  dividendYield: number | null;
}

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
function lastFour(quarters: readonly Period[], today: number) {
  const four = quarters.slice(-4);
  const inARow = four.length === 4 && isRecent(four[3]!.end, today, 200) && daysBetween(four[0]!.end, four[3]!.end) < 300;
  return (key: Figure) => (inARow && four.every((q) => q[key] !== null) ? four.reduce((total, q) => total + q[key]!, 0) : null);
}

/** Percent a year over three years, and whether it had to be worked out from fiscal years. */
function threeYearGrowth(company: Company, year: Period | null, today: number) {
  const then = year && company.years.find((y) => hasFigures(y) && Math.abs(daysBetween(y.end, year.end) - 3 * 365) < 45);
  return (key: Figure) => {
    const found = company.trailing?.[key];
    const quarterly = found?.years === 3 && isRecent(found.end, today, 200) ? found : null;
    const now = quarterly ? quarterly.now : year?.[key], before = quarterly ? quarterly.then : then?.[key];
    return {
      rate: now != null && before != null && now > 0 && before > 0 ? 100 * yearlyRate(before, now, 3) : null,
      byYear: !quarterly,
    };
  };
}

/** Compares only years next to each other: a missing one isn't bridged. */
function yearsUp(years: readonly Period[]): CompanyNumbers["yearsUp"] {
  const compared = years.slice(1).flatMap((y, i) => {
    const before = years[i]!;
    const apart = Math.abs(daysBetween(before.end, y.end) - 365);
    return y.eps === null || before.eps === null || apart > 45 ? [] : [y.eps > before.eps];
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
    netMargin: percentOf(annual.netIncome, sales),
    returnOnEquity: percentOf(annual.netIncome, annual.equity),
    operatingCashFlow: annual.operatingCashFlow,
    longTermDebt: annual.longTermDebt,
    debtToEquity: over(annual.longTermDebt, annual.equity),
  };
}

function dividendYield(dividends: History["dividends"], price: number | null, today: number): number | null {
  if (!dividends || !price) return null;
  const paid = dividends.filter((d) => isRecent(d.date, today, 365)).reduce((total, d) => total + d.amount, 0);
  return (100 * paid) / price;
}

function valuation({ currency }: Company, price: number | null, marketValue: number | null, total: ReturnType<typeof lastFour>) {
  if (currency) return { priceEarnings: null, priceSales: null };
  return { priceEarnings: over(price || null, total("eps")), priceSales: over(marketValue, total("sales")) };
}

/**
 * `receipt` withholds what needs the price and the share count to be of the same thing. A company that
 * reports in another currency has nothing that sets the price, in dollars, against its figures.
 */
export function companyNumbers(company: Company, history: History, index: readonly Bar[], receipt: boolean, today = Date.now()): CompanyNumbers {
  const price = history.bars.at(-1)?.close ?? null;
  const shares = receipt ? null : company.shares;
  const marketValue = shares && price ? shares * price : null;
  const total = lastFour(company.quarters, today);
  const last = company.years.findLast(hasFigures);
  const year = last && isRecent(last.end, today, 550) ? last : null;
  const growth = threeYearGrowth(company, year, today);
  const eps = growth("eps"), sales = growth("sales");
  return {
    ...(company.currency && { currency: company.currency }),
    marketValue,
    shares,
    epsEstimated: company.quarters.at(-1)?.epsEstimated ?? false,
    ...valuation(company, receipt ? null : price, marketValue, total),
    epsGrowth: eps.rate,
    salesGrowth: sales.rate,
    byYear: { eps: eps.byYear, sales: sales.byYear },
    // The last three changes: more years are kept, for growth over five.
    yearsUp: yearsUp(company.years.slice(-4)),
    ...yearFigures(company, year),
    beta: beta(history.bars, index),
    dividendYield: dividendYield(history.dividends, price, today),
  };
}
