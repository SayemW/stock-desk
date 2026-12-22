// The trend reports, worked out as the screens they are.
import { latestMeasured, screenStocks, type Measured, type Ranks } from "./measures.ts";
import { AVERAGE_RISING } from "../shared/measures.ts";
import { TREND_REPORTS, type TrendReport } from "../shared/trend-reports.ts";
import type { Report, Row } from "../shared/types.ts";

export const isTrend = (name: string): name is TrendReport => Object.hasOwn(TREND_REPORTS, name);

const YEAR = "changeOver:12:m";
const COLUMNS = ["price", "change", "volumeVsAverage", "offHigh", YEAR, "epsChange0", "salesChange0"];

/** The strongest first. */
export function trendReport(name: TrendReport, ranks: Ranks, measured: Measured = latestMeasured()): Pick<Report, "asOf" | "covered" | "rows" | "column"> {
  const { asOf, total, rows } = screenStocks({ rules: TREND_REPORTS[name].rules, columns: COLUMNS }, ranks, measured);
  const found = rows.map(({ symbol, name: company, values }) => {
    const number = (key: string) => (typeof values[key] === "number" ? values[key] : null);
    const row: Row = {
      symbol, name: company, price: number("price")!, change: number("change"), volumeVsAverage: number("volumeVsAverage"),
      offHigh: number("offHigh"), yearChange: number(YEAR), epsChange: number("epsChange0"), salesChange: number("salesChange0"),
      ...(values.epsEstimated && { epsEstimated: true }),
    };
    return { row, strength: number("strength12") ?? 0 };
  });
  found.sort((a, b) => b.strength - a.strength || a.row.symbol.localeCompare(b.row.symbol));
  return { asOf, covered: total, rows: found.map(({ row }) => row), column: AVERAGE_RISING };
}
