// The splits that are new and the first days of new stocks, without a price: SEC's part of the evening needs them, and nothing
// else of what Yahoo says. They go to it as a file that anybody can see, so it has a handful of stocks and never all.
import { readFileSync, writeFileSync } from "node:fs";
import { db } from "../src/server/db.ts";
// Makes the table.
import "../src/server/bulk.ts";
import { isDay as isWritten } from "../src/shared/past-day.ts";
import type { RawStock } from "../src/shared/kept.ts";
import type { Split } from "../src/shared/types.ts";
import { isName } from "./history-form.ts";

interface Known { symbol: string; firstTrade: string | null; splits: Split[] }

/** So many days back a split or a new stock counts as news: an evening whose SEC part failed is made up for by the next one. */
const NEWS = 14;
/** On any evening it's a handful. More would be the whole list, and that isn't for everybody to have. */
const MOST = 300;

/** Whether `some` doesn't have all of `all`. Both ways, as Yahoo takes a split back now and then. */
const lacks = (some: readonly Split[], all: readonly Split[]) => all.some((s) => !some.some((h) => h.date === s.date && h.ratio === s.ratio));

/**
 * Of the stocks with something new only: a split or a first day of the last two weeks, or one that `before`, the history
 * before this evening, doesn't have so. The others SEC's step has kept from its own evenings. Only what is named here gets in.
 */
export function writeSplits(file: string, day: string, before: ReadonlyMap<string, Pick<RawStock, "splits" | "firstTrade">>): number {
  const rows = db.prepare("SELECT symbol, first_trade, splits FROM prices WHERE splits IS NOT NULL ORDER BY symbol").all();
  const since = new Date(Date.parse(day) - NEWS * 86_400_000).toISOString().slice(0, 10);
  const all = rows.map((r): Known => ({
    symbol: String(r.symbol), firstTrade: r.first_trade ? String(r.first_trade) : null,
    splits: (JSON.parse(String(r.splits)) as Split[]).map(({ date, ratio }) => ({ date, ratio })),
  })).filter(({ symbol, firstTrade, splits }) => {
    const had = before.get(symbol), isOther = had ? had.firstTrade !== firstTrade || lacks(had.splits, splits) || lacks(splits, had.splits) : before.size > 0;
    return isOther || [firstTrade, ...splits.map((s) => s.date)].some((date) => date !== null && date >= since);
  });
  if (all.length > MOST) throw new Error(`${all.length} stocks with new splits: that can't be`);
  writeFileSync(file, JSON.stringify(all));
  return all.length;
}

const isDay = (x: unknown): x is string => typeof x === "string" && isWritten(x);
const isSplit = (s: unknown): s is Split => {
  const { date, ratio, ...rest } = (s ?? {}) as Partial<Split>;
  return isDay(date) && typeof ratio === "number" && Number.isFinite(ratio) && ratio > 0 && !Object.keys(rest).length;
};
function isKnown(one: unknown): one is Known {
  const { symbol, firstTrade, splits, ...rest } = (one ?? {}) as Partial<Known>;
  return typeof symbol === "string" && isName(symbol) && (firstTrade === null || isDay(firstTrade)) && Array.isArray(splits) && splits.every(isSplit) && !Object.keys(rest).length;
}

/** Into the store in place of what there is of each stock; a price has no place in it. Throws where anything has another form, and takes nothing then. */
export function takeSplits(file: string, now = Date.now()): number {
  const all: unknown = JSON.parse(readFileSync(file, "utf8"));
  if (!Array.isArray(all) || !all.every(isKnown)) throw new Error("The list of splits has another form");
  const put = db.prepare("INSERT OR REPLACE INTO prices (symbol, outcome, bars, fetched_at, splits, first_trade) VALUES (?, 'ok', NULL, ?, ?, ?)");
  db.exec("BEGIN");
  for (const { symbol, firstTrade, splits } of all) put.run(symbol, now, JSON.stringify(splits), firstTrade);
  db.exec("COMMIT");
  return all.length;
}
