// Yahoo's answer for one stock can bring the prices of up to five more, asked for as comparisons. They have open, high,
// low and close, at the times of the first one, but no volume, splits or dividends.
import { parseEntries, type IntradayBar, type MinutesAnswer } from "./intraday.ts";

/** So many at most: of more, Yahoo gives five and says nothing about the others. */
export const BESIDE = 5;

/** The one they stand beside. It trades all day, so no time is missing. */
const MAIN = "SPY";

export const besideUrl = (names: readonly string[], query: string) =>
  `https://query1.finance.yahoo.com/v8/finance/chart/${MAIN}?${query}&comparisons=${names.map(encodeURIComponent).join(",")}`;

type Prices = Partial<Record<"open" | "high" | "low" | "close", (number | null)[]>>;
export interface BesideAnswer {
  chart: { result?: { timestamp?: number[]; comparisons?: ({ symbol: string; chartPreviousClose?: number | null } & Prices)[] }[] };
}

/** What came of one of them. */
export interface Beside {
  /** The volume is 0, for "not known". */
  entries: IntradayBar[];
  /** Its close on the session before the first of the times. */
  before: number | null;
}

/** By Yahoo's symbol. One that Yahoo left out is missing. */
export function readBeside({ chart }: BesideAnswer): Map<string, Beside> {
  const { timestamp, comparisons = [] } = chart.result?.[0] ?? {};
  return new Map(comparisons.map(({ symbol, chartPreviousClose, ...prices }) => {
    const answer: MinutesAnswer = { chart: { result: [{ meta: {}, timestamp, indicators: { quote: [prices] } }] } };
    return [symbol, { entries: parseEntries(answer), before: chartPreviousClose ?? null }];
  }));
}
