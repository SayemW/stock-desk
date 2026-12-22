// The reports that pick stocks by their measures and ratings, not by their bars.
import { latestMeasured, type Measured, type Ranks } from "./measures.ts";
import { officialKey, type Value } from "../shared/measure-types.ts";
import { overPeriod } from "../shared/measures.ts";
import { MIN_PRICE, MIN_VOLUME, TOP } from "../shared/reports.ts";
import { isComing, justOut } from "../shared/results.ts";
import type { Report, Row } from "../shared/types.ts";

type Stock = Measured["stocks"] extends ReadonlyMap<string, infer S> ? S : never;
type Picked = Pick<Report, "asOf" | "covered" | "rows">;

const number = (s: Stock, id: string) => (typeof s.values[id] === "number" ? s.values[id] : null);

/** The stocks with a price of the latest session, and those of them that trade enough for a report. */
function traded({ stocks, snapshot: { asOf } }: Measured) {
  const all = [...stocks.values()].filter((s) => asOf !== null && s.series.time.at(-1) === asOf);
  return { asOf, covered: all.length, enough: all.filter((s) => number(s, "price")! >= MIN_PRICE && (number(s, "avgVolume") ?? 0) >= MIN_VOLUME) };
}

/** How earnings and sales grew in the latest quarter, for a row. */
export function growthOf(values: Record<string, Value>): Pick<Row, "epsChange" | "salesChange" | "epsOfficial"> {
  const change = (key: string) => (typeof values[key] === "number" ? values[key] : null), official = officialKey("epsChange0");
  return { epsChange: change("epsChange0"), salesChange: change("salesChange0"), ...(official in values && { epsOfficial: change(official) }) };
}

const rowOf = (s: Stock): Row => ({
  symbol: s.symbol, name: s.name, price: number(s, "price")!, change: number(s, "change"),
  volumeVsAverage: number(s, "volumeVsAverage"), offHigh: number(s, "offHigh"), yearChange: overPeriod(s.series, "changeOver", 12, "m"),
  ...growthOf(s.values),
  ...(s.values.epsEstimated && { epsEstimated: true }),
});

/** Stocks whose results came out in the days up to the latest session, newest first, then the largest rise. */
export function justReported(measured = latestMeasured()): Picked {
  const { asOf, covered, enough } = traded(measured);
  const day = (s: Stock) => s.values.reported as string | null;
  const found = enough.filter((s) => day(s) && justOut(day(s)!, asOf!));
  found.sort((a, b) => day(b)!.localeCompare(day(a)!) ||
    (number(b, "sinceResults") ?? -Infinity) - (number(a, "sinceResults") ?? -Infinity) || a.symbol.localeCompare(b.symbol));
  // Until the new figures are in, the stored growth is an older quarter's.
  const rows = found.map((s) => (s.values.resultsFiled ? rowOf(s) : { ...rowOf(s), epsChange: null, salesChange: null, epsOfficial: undefined, awaiting: true }));
  return { asOf, covered, rows };
}

/** Stocks whose next results should come within two weeks, going by last year's day; soonest first, then the largest company. */
export function resultsExpected(measured = latestMeasured()): Picked {
  const { asOf, covered, enough } = traded(measured);
  const day = (s: Stock) => s.values.expected as string | null;
  const found = enough.filter((s) => day(s) && isComing(day(s)!, asOf!));
  found.sort((a, b) => day(a)!.localeCompare(day(b)!) || (number(b, "marketValue") ?? 0) - (number(a, "marketValue") ?? 0) || a.symbol.localeCompare(b.symbol));
  return { asOf, covered, rows: found.map(rowOf) };
}

/** Stocks high in the combined rating, and in strength and earnings by themselves; the best first. */
export function topRated({ grades, prices }: Ranks, measured = latestMeasured()): Picked {
  const { asOf, covered, enough } = traded(measured);
  const combined = (s: Stock) => grades?.strength?.combined[s.symbol] ?? 0;
  const strength = (s: Stock) => prices?.ratings[s.symbol]?.months12 ?? 0;
  const found = enough.filter((s) => combined(s) >= TOP.combined && strength(s) >= TOP.parts && (grades?.ranks[s.symbol]?.earnings ?? 0) >= TOP.parts);
  found.sort((a, b) => combined(b) - combined(a) || strength(b) - strength(a) || a.symbol.localeCompare(b.symbol));
  return { asOf, covered, rows: found.map(rowOf) };
}
