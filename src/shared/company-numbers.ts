// A company's numbers beside its quarters: what it's valued at, how it has grown and what it owes.
import type { Bar, Company, History } from "./types.ts";

export interface CompanyNumbers {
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
  /** Dividends of the last year as a percent of the price; 0 where none were paid. */
  dividendYield: number | null;
}

const DAY = 86_400_000;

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

/** `receipt` withholds what needs the price and the share count to be of the same thing. */
export function companyNumbers(company: Company, history: History, index: readonly Bar[], receipt: boolean, today = Date.now()): CompanyNumbers {
  const price = history.bars.at(-1)?.close ?? null;
  // Not after today either: a date in the future is a slip in the data.
  const recent = (end: string, days: number) => Date.parse(end) <= today && today - Date.parse(end) <= days * DAY;
  const four = company.quarters.slice(-4);
  // Four quarters in a row, the last one lately: otherwise their sum isn't a year's.
  const inARow = four.length === 4 && recent(four[3]!.end, 200) && Date.parse(four[3]!.end) - Date.parse(four[0]!.end) < 300 * DAY;
  const sum = (key: "eps" | "sales") =>
    inARow && four.every((q) => q[key] !== null) ? four.reduce((total, q) => total + q[key]!, 0) : null;
  const eps = sum("eps"), sales = sum("sales");
  const marketValue = !receipt && company.shares && price ? company.shares * price : null;

  const years = company.years.filter((y) => y.eps !== null || y.sales !== null);
  const last = years.at(-1);
  const year = last && recent(last.end, 550) ? last : null;
  const then = year && years.find((y) => Math.abs((Date.parse(year.end) - Date.parse(y.end)) / DAY - 3 * 365) < 45);
  const quarterly = (key: "eps" | "sales") => {
    const found = company.trailing?.[key];
    return found && found.years === 3 && recent(found.end, 200) ? found : null;
  };
  const growth = (key: "eps" | "sales") => {
    const found = quarterly(key);
    const now = found ? found.now : year?.[key], before = found ? found.then : then?.[key];
    return now != null && before != null && now > 0 && before > 0 ? 100 * ((now / before) ** (1 / 3) - 1) : null;
  };
  // Only years next to each other: a missing one isn't bridged.
  const compared = company.years.slice(1).flatMap((y, i) => {
    const before = company.years[i]!;
    const apart = (Date.parse(y.end) - Date.parse(before.end)) / DAY;
    return y.eps === null || before.eps === null || Math.abs(apart - 365) > 45 ? [] : [y.eps > before.eps];
  });

  const annual = year ? company.annual : null;
  const percent = (part: number | null | undefined, whole: number | null | undefined) =>
    part != null && whole != null && whole > 0 ? (100 * part) / whole : null;
  const paid = history.dividends
    ?.filter((d) => recent(d.date, 365))
    .reduce((total, d) => total + d.amount, 0);
  return {
    marketValue,
    shares: receipt ? null : company.shares,
    priceEarnings: !receipt && price && eps !== null && eps > 0 ? price / eps : null,
    priceSales: marketValue !== null && sales !== null && sales > 0 ? marketValue / sales : null,
    epsGrowth: growth("eps"),
    salesGrowth: growth("sales"),
    byYear: { eps: !quarterly("eps"), sales: !quarterly("sales") },
    yearsUp: compared.length ? { up: compared.filter(Boolean).length, of: compared.length } : null,
    grossMargin: percent(annual?.grossProfit, year?.sales),
    operatingMargin: percent(annual?.operatingIncome, year?.sales),
    netMargin: percent(annual?.netIncome, year?.sales),
    returnOnEquity: percent(annual?.netIncome, annual?.equity),
    operatingCashFlow: annual?.operatingCashFlow ?? null,
    longTermDebt: annual?.longTermDebt ?? null,
    debtToEquity: annual?.longTermDebt != null && annual.equity != null && annual.equity > 0 ? annual.longTermDebt / annual.equity : null,
    beta: beta(history.bars, index),
    dividendYield: paid !== undefined && price ? (100 * paid) / price : null,
  };
}
