// For the build's log: what is suddenly far from the day before, or gone. Sales of a past period, and splits.
import type { DatabaseSync } from "node:sqlite";
import { isCut } from "../src/shared/catch-up.ts";
import { basisOf, withoutKnown } from "../src/shared/later-splits.ts";
import type { Bar, Period, Split } from "../src/shared/types.ts";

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

/** The splits that each company's figures were read with. */
export type SplitsKnown = Map<string, Split[]>;
export const splitsKnown = (db: DatabaseSync, wanted: ReadonlySet<string>): SplitsKnown => new Map(
  db.prepare("SELECT symbol, filed FROM companies WHERE filed IS NOT NULL").all().filter((r) => wanted.has(String(r.symbol))).map((r) => [String(r.symbol), basisOf(String(r.filed))?.splits ?? []]));

/** Companies read without a split that was known, with the days of prices there are, and those whose prices came cut short. */
export function splitsGone(db: DatabaseSync, before: SplitsKnown, now: SplitsKnown): string {
  const days = new Map<string, number>(), short: string[] = [];
  for (const r of db.prepare("SELECT symbol, bars, first_trade FROM prices WHERE bars IS NOT NULL").iterate()) {
    const symbol = String(r.symbol), bars = JSON.parse(String(r.bars)) as Bar[];
    days.set(symbol, bars.length);
    if (now.has(symbol) && isCut(bars, r.first_trade as string | null)) short.push(symbol);
  }
  const gone = [...before].flatMap(([symbol, was]) => { const is = now.get(symbol), lost = is ? withoutKnown(was, is) : []; return lost.length ? [`${symbol} ${lost.map((s) => s.date).join(" ")}, ${days.get(symbol) ?? 0} days`] : []; });
  const said = (list: string[], between: string) => `${list.length}${list.length ? ` (${list.slice(0, NAMED).join(between)}${list.length > NAMED ? `${between}…` : ""})` : ""}`;
  return `Companies with a split less than the day before: ${said(gone, "; ")}; with prices cut short: ${said(short.sort(), ", ")}`;
}
