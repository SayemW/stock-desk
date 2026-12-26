// Live prices over what the table has stored.
import { atPrice, type LiveQuote, type Stored as StoredValues } from "../shared/live.ts";
import type { TableValues } from "../shared/measure-types.ts";
import type { Rated } from "./table-cells.ts";

export type Quote = Omit<LiveQuote, "at">;
export type TimedQuote = Quote & { at: number; day: string };
type Stored = Pick<TableValues["rows"][number], "priceDay" | "partial">;

export function superseded(day: string, stored?: Stored) {
  if (!stored) return false;
  return stored.priceDay > day || (stored.priceDay === day && !stored.partial);
}

/** Always worked out from what is stored, so that putting in a second quote starts afresh. */
export function withQuote(row: Rated, stored?: StoredValues, quote?: Quote & { day: string }): Rated {
  if (!quote) return row;
  return { ...row, values: { ...row.values, ...(stored ? atPrice(stored, quote) : { price: quote.price, change: quote.change }) } };
}
