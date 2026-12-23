// A quarter's adjusted earnings stand in its own release, and again a year later as the year before. Where the two
// are far apart, the company has restated them or one was misread. Counts for the log, and the list for whoever looks:
//   node scripts/releases-twice.ts releases.csv
import { readFileSync } from "node:fs";

interface Cells { quarter: string; adjusted: string; before: string; official: string; how: string }
export interface Twice { symbol: string; quarter: string; own: number; later: number; official: string; how: string; laterHow: string }

const DAY = 86_400_000;
/** A quarter that ends on a weekday of its own can end some days earlier or later than the year before. */
const isYearBefore = (early: string, late: string) => Math.abs((Date.parse(late) - Date.parse(early)) / DAY - 365) <= 20;

/** Every quarter that the table gives twice, in the table's order. */
export function givenTwice(csv: string): Twice[] {
  const [head, ...lines] = csv.trimEnd().split(/\r?\n/);
  if (!head!.includes("adjusted_year_before")) return []; // the table of the growth
  const companies = new Map<string, Cells[]>();
  for (const line of lines) {
    const [symbol, quarter, adjusted, before, official, , , how] = line.split(",") as [string, string, string, string, string, string, string, string];
    if (quarter) companies.set(symbol, [...(companies.get(symbol) ?? []), { quarter, adjusted, before, official, how }]);
  }
  return [...companies].flatMap(([symbol, rows]) => rows.flatMap((late) => {
    const early = late.before && rows.find((row) => row.adjusted && isYearBefore(row.quarter, late.quarter));
    return early ? [{ symbol, quarter: early.quarter, own: Number(early.adjusted), later: Number(late.before), official: early.official, how: early.how, laterHow: late.how }] : [];
  }));
}

/** Rounding aside. */
const isSame = ({ own, later }: Twice) => Math.abs(own - later) < 0.0051;
/** Neither the same nor within three cents or a tenth. */
export const isFar = ({ own, later }: Twice) => Math.abs(own - later) > Math.max(0.0301, 0.1 * Math.abs(own));
/** As good as certainly a sign that was lost. */
export const isTurned = (one: Twice) => isFar(one) && isSame({ ...one, later: -one.later });

export function twiceLine(csv: string): string {
  const all = givenTwice(csv), far = all.filter(isFar);
  return `${all.length} quarters are given again a year later: ${all.filter(isSame).length} the same, ${far.length} far apart (${new Set(far.map((t) => t.symbol)).size} companies), ${far.filter(isTurned).length} of them with the other sign alone.`;
}

if (import.meta.main) {
  const csv = readFileSync(process.argv[2] ?? "releases.csv", "utf8");
  console.log("symbol,quarter,own,a_year_later,official,how,how_a_year_later");
  for (const t of givenTwice(csv).filter(isFar)) console.log([t.symbol, t.quarter, t.own, t.later, t.official, t.how, t.laterHow].join(","));
  console.error(twiceLine(csv));
}
