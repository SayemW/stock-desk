// For the build's log: companies whose sales of a past period are suddenly far from what they were the day before.
import type { DatabaseSync } from "node:sqlite";
import type { Period } from "../src/shared/types.ts";

/** Reports filed anew don't change sales by so many times. A rule of ours that goes wrong does, and so does another currency. */
const FAR = 5;
const NAMED = 60;

/** Each company's sales by the first and last day of the period. */
export type SalesKnown = Map<string, Map<string, number>>;
export function salesKnown(db: DatabaseSync, wanted: ReadonlySet<string>): SalesKnown {
  const known: SalesKnown = new Map();
  const rows = db.prepare("SELECT symbol, json_extract(data, '$.quarters') AS quarters, json_extract(data, '$.years') AS years FROM companies WHERE data IS NOT NULL");
  for (const { symbol, quarters, years } of rows.iterate()) {
    if (!wanted.has(String(symbol))) continue;
    const periods = [quarters, years].flatMap((list) => JSON.parse(String(list ?? "[]")) as Period[]);
    known.set(String(symbol), new Map(periods.flatMap(({ start, end, sales }) => (sales === null ? [] : [[`${start} ${end}`, sales] as const]))));
  }
  return known;
}

const isFar = (was: number, is: number) => (was === 0 || is === 0 ? was !== is : is / was > FAR || is / was < 1 / FAR);

export function farFrom(before: SalesKnown, now: SalesKnown): string {
  const far = [...before].filter(([symbol, was]) => [...was].some(([period, sales]) => { const is = now.get(symbol)?.get(period); return is !== undefined && isFar(sales, is); })).map(([symbol]) => symbol);
  return `Companies whose sales of a past period are more than ${FAR} times off those of the day before: ${far.length}${far.length ? ` (${far.slice(0, NAMED).join(", ")}${far.length > NAMED ? ", …" : ""})` : ""}`;
}
