// The adjusted earnings in the published release, for the night and the apps at home, which read no company's
// releases themselves. Only figures, days and SEC's addresses go in: no words of a company's.
import { READER, type Kept, type Row } from "./adjusted.ts";
import { db } from "./db.ts";

/** A quarter or year: its end, the day its release came out, the figure, that of the year before, and the release. */
type Figure = [end: string, filed: string, now: number, before: number | null, filing: string];
interface Published {
  /** The figures are on the shares of this day, with these splits known. */
  asOf: string;
  splits: string[];
  quarters: Figure[];
  older: Figure[];
  years: Figure[];
  growth: [end: string, now: number, then: number] | null;
}
export type PublishedAdjusted = Record<string, Published>;

const figures = (rows: readonly Row[] = []) => rows.flatMap(({ quarter, filed, adjusted: { now, before }, filing }): Figure[] =>
  (quarter && filing && now !== null ? [[quarter, filed, now, before, filing]] : []));

/** Of these companies, those that have any. */
export function adjustedToPublish(symbols: readonly string[]): PublishedAdjusted {
  const wanted = new Set(symbols), all: PublishedAdjusted = {};
  for (const row of db.prepare("SELECT symbol, data FROM adjusted WHERE reader = ? ORDER BY symbol").iterate(READER)) {
    const symbol = String(row.symbol), { asOf, splits, rows, older, years, growth: { quarters: sums } } = JSON.parse(String(row.data)) as Kept;
    const quarters = figures(rows), { end, now, then } = sums;
    if (!wanted.has(symbol) || !quarters.length) continue;
    all[symbol] = { asOf, splits, quarters, older: figures(older), years: figures(years), growth: end !== null && now !== null && then !== null ? [end, now, then] : null };
  }
  return all;
}

const DAY = /^\d{4}-\d\d-\d\d$/, FILING = /^https:\/\/www\.sec\.gov\/Archives\/edgar\/data\/[\w./-]{1,150}$/;
const isDay = (x: unknown) => typeof x === "string" && DAY.test(x);
const areFigures = (x: unknown): x is Figure[] => Array.isArray(x) && x.every((f: unknown) =>
  Array.isArray(f) && isDay(f[0]) && isDay(f[1]) && Number.isFinite(f[2]) && (f[3] === null || Number.isFinite(f[3])) && FILING.test(String(f[4])));
const isGrowth = (x: unknown) => x === null || (Array.isArray(x) && isDay(x[0]) && Number.isFinite(x[1]) && Number.isFinite(x[2]));

function isPublished(input: unknown): input is Published {
  const { asOf, splits, quarters, older, years, growth } = (input ?? {}) as Partial<Published>;
  return isDay(asOf) && Array.isArray(splits) && splits.every(isDay) && [quarters, older, years].every(areFigures) && isGrowth(growth);
}

function kept(symbol: string, { asOf, splits, quarters, older, years, growth }: Published): Kept {
  const rows = (from: Figure[]) => from.map(([quarter, filed, now, before, filing]): Row => ({ symbol, quarter, filed, adjusted: { now, before }, official: { now: null, before: null }, filing, how: "" }));
  const none = { end: null, now: null, then: null }, [end, now, then] = growth ?? [];
  return {
    asOf, splits, said: {}, rows: rows(quarters), older: rows(older), years: rows(years), none: "",
    growth: { quarters: growth ? { end: end!, now: now!, then: then! } : none, year: none, filings: [], how: "" },
  };
}

/** Puts a release's in place of those here, to be called within a transaction; a release without any changes nothing. */
export function takeAdjusted(input: unknown): void {
  const all = Object.entries(input ?? {}).filter((entry): entry is [string, Published] => isPublished(entry[1]));
  if (!all.length) return;
  db.exec("DELETE FROM adjusted");
  const put = db.prepare("INSERT INTO adjusted (symbol, reader, latest, data, checked_at) VALUES (?, ?, '', ?, ?)");
  for (const [symbol, one] of all) put.run(symbol, READER, JSON.stringify(kept(symbol, one)), Date.now());
}
