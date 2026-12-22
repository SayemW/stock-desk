// The table's own columns, from a stock's measures: what a report shows before the chosen columns are here.
import type { StockRow } from "./industry.ts";
import { lossKey, officialKey } from "./measure-types.ts";
import type { Row } from "./types.ts";

/** The measures such a row is made from. */
export const ROW_MEASURES = ["price", "change", "volumeVsAverage", "offHigh", "changeOver:12:m", "epsChange0", "salesChange0"];

export function reportRow({ symbol, name, values }: StockRow): Row {
  const number = (key: string) => (typeof values[key] === "number" ? values[key] : null), official = officialKey("epsChange0");
  return {
    symbol, name, price: number("price")!, change: number("change"), volumeVsAverage: number("volumeVsAverage"), offHigh: number("offHigh"),
    yearChange: number("changeOver:12:m"), epsChange: number("epsChange0"), salesChange: number("salesChange0"),
    ...(values[lossKey("epsChange0")] && { epsFromLoss: true as const }),
    ...(values.epsEstimated && { epsEstimated: true as const }), ...(official in values && { epsOfficial: number(official) }),
  };
}
