// The quarters and years from before those that a company is stored with. Only the page of one stock shows
// them, so they are kept apart from what every rating and screen reads, as lists that take little room.
import { percentKept } from "./kept-digits.ts";
import { daysAfter, daysBetween } from "./periods.ts";
import type { Company, Financials, Period } from "./types.ts";

export type OlderFigures = Pick<Financials, "quarters" | "years" | "missing">;

/** A list for each figure, in the order of the periods. */
interface ShortPeriods {
  end: string[];
  /** Days from the start to the end; null for a period whose report is missing. */
  days: (number | null)[];
  /** Days from the end to the announcement. */
  announced: (number | null)[];
  eps: (number | null)[];
  sales: (number | null)[];
  epsChange: (number | null)[];
  salesChange: (number | null)[];
  margin: (number | null)[];
  /** What holds, added up: 1 for earnings that were worked out, 2 for such sales, 4 for a change in earnings from a loss. */
  marks: number[];
  /** By its place in the order: the split of a receipt since then that no report tells of. */
  beforeSplit?: Record<string, string>;
  /** The places in the order of earnings that aren't filed but worked out from the profit; absent where there are none. */
  workedOut?: number[];
  /** By its place in the order: what stands beside a company's adjusted earnings. Only in a stock's ready-made file. */
  adjusted?: Record<string, NonNullable<Period["adjusted"]>>;
}

export interface ShortFigures {
  quarters: ShortPeriods;
  years: ShortPeriods;
  missing?: Financials["missing"];
}

/** Percentages, to as many decimals as the page can show. */
const percent = (value: number | null | undefined) => (value == null ? null : percentKept(value));

const short = (periods: readonly Period[]): ShortPeriods => ({
  end: periods.map((p) => p.end),
  days: periods.map((p) => (p.start ? daysBetween(p.start, p.end) : null)),
  announced: periods.map((p) => (p.announced ? daysBetween(p.end, p.announced) : null)),
  eps: periods.map((p) => p.eps),
  sales: periods.map((p) => p.sales),
  epsChange: periods.map((p) => percent(p.epsChange)),
  salesChange: periods.map((p) => percent(p.salesChange)),
  margin: periods.map((p) => percent(p.margin)),
  marks: periods.map((p) => (p.epsDerived ? 1 : 0) + (p.salesDerived ? 2 : 0) + (p.epsFromLoss ? 4 : 0)),
  ...(periods.some((p) => p.beforeSplit) && { beforeSplit: Object.fromEntries(periods.flatMap((p, i) => (p.beforeSplit ? [[i, p.beforeSplit]] : []))) }),
  ...(periods.some((p) => p.epsWorkedOut) && { workedOut: periods.flatMap((p, i) => (p.epsWorkedOut ? [i] : [])) }),
  ...(periods.some((p) => p.adjusted) && { adjusted: Object.fromEntries(periods.flatMap((p, i) => (p.adjusted ? [[i, p.adjusted]] : []))) }),
});

const read = (s: ShortPeriods): Period[] => s.end.map((end, i) => ({
  start: s.days[i] == null ? "" : daysAfter(end, -s.days[i]), end, eps: s.eps[i]!, sales: s.sales[i]!,
  epsChange: s.epsChange[i]!, ...(s.marks[i]! >= 4 && { epsFromLoss: true as const }), salesChange: s.salesChange[i]!, margin: s.margin[i]!,
  epsDerived: s.marks[i]! % 2 === 1, salesDerived: s.marks[i]! % 4 >= 2, announced: s.announced[i] == null ? null : daysAfter(end, s.announced[i]),
  ...(s.beforeSplit?.[i] && { beforeSplit: s.beforeSplit[i] }),
  ...(s.workedOut?.includes(i) && { epsWorkedOut: true as const }),
  ...(s.adjusted?.[i] && { adjusted: s.adjusted[i] }),
}));

export const shortFigures = ({ quarters, years, missing }: OlderFigures): ShortFigures =>
  ({ quarters: short(quarters), years: short(years), ...(missing?.length && { missing }) });

/** The same with something changed, as short as before. */
export const changed = ({ missing, ...older }: ShortFigures, change: (figures: Pick<Financials, "quarters" | "years">) => Pick<Financials, "quarters" | "years">): ShortFigures =>
  shortFigures({ ...change({ quarters: read(older.quarters), years: read(older.years) }), missing });

/** All that is known of a company's quarters and years: the older ones, then those it is stored with. */
export function allFigures({ quarters, years, currency }: Pick<Company, "quarters" | "years" | "currency">, older: ShortFigures | null): Financials {
  return {
    quarters: [...(older ? read(older.quarters) : []), ...quarters], years: [...(older ? read(older.years) : []), ...years],
    missing: older?.missing ?? [], ...(currency && { currency }),
    note: quarters.length + years.length ? null : "SEC's filings give no earnings or sales for this company.",
  };
}
