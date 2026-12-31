/** A day, week or month of trading. `time` is YYYY-MM-DD in New York. Prices are split-adjusted. */
export interface Bar {
  time: string;
  /** NaN on the page while only the day's price, high, low and volume are known, as from a row of the table. */
  open: number;
  high: number;
  low: number;
  close: number;
  volume: number;
  /** The day was still trading when this was fetched: the close and volume are only so far. */
  partial?: boolean;
  /** Of today's bar: the close before it as Yahoo names it today, on today's shares. The bar before may be on others. */
  closeBefore?: number;
}

export interface Split {
  date: string;
  /** New shares per old share: 4 for a 4-for-1 split, 0.1 for a 1-for-10 reverse split. */
  ratio: number;
}

/** A quarter's (or a year's) earnings per share as the company adjusts them, from its results release, on today's shares. */
export interface AdjustedQuarter {
  end: string;
  /** The day the release came out. */
  filed: string;
  now: number;
  /** The same period a year before, as the same release has it. */
  before: number | null;
  /** The release's address at SEC. */
  filing: string;
  /** The row it's from, after what to be careful about, as in "Unchecked: Adjusted EPS". */
  how: string;
}

/** What a company calls adjusted. Whatever isn't in here has only its official figure. */
export interface AdjustedEps {
  /** Newest first. */
  quarters: AdjustedQuarter[];
  /** Those of the two years before: with `quarters` 12 in a row where none is missing, each with its own `before`. */
  older: AdjustedQuarter[];
  /** The latest four full fiscal years. */
  years: AdjustedQuarter[];
  /** The last four quarters together, and the same three years before. */
  growth: { end: string; now: number; then: number; how: string } | null;
}

export interface History {
  symbol: string;
  bars: Bar[];
  splits: Split[];
  firstTradeDate: string | null;
  fetchedAt: string;
  /** Cash paid per share, on today's shares, by the day it went ex-dividend. Oldest first. */
  dividends?: { date: string; amount: number }[];
  /** The day up to which dividends and splits are known, where the bars reach further. */
  eventsUntil?: string;
  /** There are bars from before the first one here, to be asked for by themselves. */
  older?: true;
  /** Yahoo gave its last days alone and lists no split for them, as it does from the night before one on: what trades before the next bell can be on other shares. */
  wasCut?: true;
}

export interface SymbolInfo {
  symbol: string;
  name: string;
  exchange: string;
  /** The listing is a depositary receipt: one stands for some other number of the company's shares. */
  receipt?: boolean;
  /** The exchange calls the listing ordinary, common or registered shares, not just "Common Stock". */
  ordinary?: boolean;
  /** No company's shares, but a fund's, or a bank's note that follows an index. */
  fund?: "ETF" | "ETN";
}

/** An exchange-traded fund or note. It's looked up and charted, and counts nowhere. */
export type Etf = Pick<SymbolInfo, "symbol" | "name" | "exchange">;

/** One fiscal quarter or year. A value is null where the filings don't give it. */
export interface Period {
  start: string;
  end: string;
  eps: number | null;
  sales: number | null;
  /** Percent change from the same period a year before; null when it can't be worked out. */
  epsChange: number | null;
  /** `epsChange` is from a loss: in percent of the loss, so that a smaller one is a rise too. */
  epsFromLoss?: true;
  salesChange: number | null;
  /** After-tax margin: net income as a percent of sales. Absent from figures stored before it was kept. */
  margin?: number | null;
  /** The profit for common shares where it isn't the net income that the margin is of. */
  common?: number;
  /** True when worked out as the difference of two reported totals (usually the fourth quarter). */
  epsDerived: boolean;
  /** No report has it, and it's the company's own figure from its results release: a fourth quarter. */
  epsGiven?: true;
  /** Not filed, but worked out from the profit and the share count. */
  epsEstimated?: true;
  /** There where `eps` is of one share, as filed, and the receipt for it has split since, first on this day: no report tells whether the shares were split too. */
  beforeSplit?: string;
  /** Not filed either, but close enough to what is to stand beside it: the filed profit over the filed average number of shares. */
  epsWorkedOut?: true;
  /** There where `eps` and `epsChange` are the company's adjusted ones: the year before's, adjusted too and as first given, and the official figures. */
  adjusted?: { before: number; /** The day its release came out. */ filed: string } & Pick<Period, "eps" | "epsChange" | "epsFromLoss" | "epsEstimated" | "epsWorkedOut">;
  salesDerived: boolean;
  /** The day the results were announced (8-K item 2.02), if found. */
  announced: string | null;
}

/** As the chart has it, in no file. */
export interface ShownPeriod extends Period {
  /** The results are out, but SEC's data doesn't have them yet: only the days are known. */
  awaited?: true;
}

export interface Financials {
  quarters: Period[];
  years: Period[];
  /** Reports SEC lists as filed whose figures its data doesn't hold. */
  missing?: { form: string; end: string; filed: string }[];
  /** What the amounts are in, like "EUR"; absent for US dollars. */
  currency?: string;
  /** Why figures are missing, for the screen to show. */
  note: string | null;
  /** They come by themselves with the first published data: this answer is only for until then. */
  coming?: true;
}
export type ShownFinancials = Omit<Financials, "quarters"> & { quarters: ShownPeriod[] };

export interface Row {
  symbol: string;
  name: string;
  price: number;
  change: number | null;
  volumeVsAverage: number | null;
  offHigh: number | null;
  yearChange: number | null;
  epsChange: number | null;
  /** `epsChange` is from a loss. */
  epsFromLoss?: true;
  salesChange: number | null;
  /** New results are out, but their figures aren't in SEC's data yet. */
  awaiting?: boolean;
  /** `epsChange` is of estimates, not of filed figures. */
  epsEstimated?: true;
  /** There where `epsChange` is of the company's adjusted earnings: the change of the official ones. */
  epsOfficial?: number | null;
  /** Shown until the measures of all stocks have them; missing while the company isn't stored. */
  marketValue?: number | null;
  description?: string | null;
}

export interface Watchlist {
  id: number;
  name: string;
  symbols: string[];
}

export type ReportName = "near-buy-point" | "breaking-out" | "new-highs" | "volume-leaders" | "just-reported" | "expected" | "top-rated" | "trend-5-months" | "trend-1-month";

/** Stocks picked out of all of them. */
export interface Report {
  title: string;
  rows: Row[];
  /** A measure the table shows while this report is open, also where the columns chosen don't have it. */
  column?: string;
  /** Stocks that had prices to look at, of how many there are. */
  covered: number;
  /** Stocks with every value required by a saved screen. */
  eligible?: number;
  expected: number;
  /** False while the download is unfinished or some prices are missing or old. */
  complete: boolean;
  /** The latest trading day among the prices; null before there are any. */
  asOf: string | null;
}

/** Where all stocks stood on one day. Shares are percents. */
export interface Breadth {
  date: string;
  above50: number | null;
  above200: number | null;
  /** Stocks that closed up and down. */
  up: number;
  down: number;
  /** Stocks past their highest and lowest of the year before. */
  highs: number | null;
  lows: number | null;
  stocks: number;
}

/** When an evening's data is there, in minutes after the close: the middle one of the last evenings, null while nothing is measured. */
export interface DataTimes { ratings: number | null; figures: number | null }

export interface Market {
  /** Oldest first; empty before there are prices. */
  days: Breadth[];
  expected: number;
  /** False while the download is unfinished or some prices are missing or old. */
  complete: boolean;
  times?: DataTimes;
  /** The session that the company figures were brought up to date after, where it's known. */
  figuresDay?: string;
}

/**
 * Earnings per share as a company adjusts them itself, without what it calls one-off, from its results
 * releases. Both sides of each comparison are adjusted; what a release gives for one side only isn't here.
 */
export interface AdjustedEarnings {
  /** Quarters and the same ones a year before. */
  quarters: { end: string; now: number; before: number }[];
  /** The latest four quarters up to `end` and the same four three years earlier; null where a release is missing. */
  growth: { end: string; now: number; then: number } | null;
}

/** A company's figures, kept for every stock so that they can be ranked and screened. */
export interface Company {
  symbol: string;
  /** SEC's industry code and its name; "" if unknown. */
  sic: string;
  industry: string;
  /** What all amounts here are in, like "EUR"; absent for US dollars, which prices are in. */
  currency?: string;
  /** Newest last. */
  quarters: Period[];
  years: Period[];
  /** Its stock is a receipt, and its earnings are of one share: a new split leaves them as they are until a report tells otherwise. */
  isPerShare?: true;
  /** The latest four quarters against the same four years earlier; missing in figures stored before this was kept. */
  trailing?: { eps: Trailing | null; sales: Trailing | null };
  /** The same against five years earlier; null where the quarters don't go back that far. */
  trailing5?: { eps: Trailing | null; sales: Trailing | null };
  /** The last five fiscal years, newest last; missing in figures stored before this was kept. */
  annuals?: YearlyReturn[];
  /** The latest fiscal year; null where not filed. */
  annual: AnnualFigures;
  /** The latest count of shares outstanding, on today's shares after a split. */
  shares: number | null;
  /** The counts in the last two years' reports, newest last; missing in figures stored before this was kept. */
  counts?: ShareCount[];
  /** The day it said that it's no longer a shell, where there's no count since: one of Yahoo's from before that isn't of this company either. */
  ceasedShell?: string;
  /** Missing until its releases have been read, and where they give no adjusted figures. */
  adjusted?: AdjustedEarnings;
}

/** A company's shares outstanding, on today's shares, and the day the report that says so was filed. */
export interface ShareCount {
  from: string;
  shares: number;
  /** The day of a reverse split after it. */
  until?: string;
}

/** Yahoo's count of a company's shares, on today's shares, and the day it is of. */
export interface YahooCount {
  shares: number;
  day: string;
}

/** Four quarters' total, and the total of the same four `years` before. */
export interface Trailing {
  /** The last day of the latest of the quarters. */
  end: string;
  now: number;
  then: number;
  /** 5 in `trailing5`; else 3, or 2 where that's as far back as the quarters go. */
  years: number;
  /** There where these are adjusted earnings: the official ones. */
  official?: Trailing | null;
  /** With `official`: the day the release of the latest of the quarters came out. */
  filed?: string;
}

export interface AnnualFigures {
  netIncome: number | null;
  grossProfit: number | null;
  operatingIncome: number | null;
  equity: number | null;
  operatingCashFlow: number | null;
  longTermDebt: number | null;
}

/** A fiscal year's profit and closing equity, each null where not filed. */
export type YearlyReturn = { end: string } & Pick<AnnualFigures, "netIncome" | "equity">;

export interface Headline {
  title: string;
  publisher: string;
  link: string;
  /** Seconds since 1970, and the day in New York. */
  time: number;
  day: string;
}
