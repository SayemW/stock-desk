// The splits and the first day of trading of each stock, without a price: SEC's part of the evening needs them, and nothing
// else of what Yahoo says. They go to it as a file that anybody may see.
import { readFileSync, writeFileSync } from "node:fs";
import { db } from "../src/server/db.ts";
// Makes the table.
import "../src/server/bulk.ts";
import { isDay as isWritten } from "../src/shared/past-day.ts";
import type { Split } from "../src/shared/types.ts";
import { isName } from "./history-form.ts";

interface Known { symbol: string; firstTrade: string | null; splits: Split[] }

/** Only what is named here gets in. */
export function writeSplits(file: string): number {
  const rows = db.prepare("SELECT symbol, first_trade, splits FROM prices WHERE splits IS NOT NULL ORDER BY symbol").all();
  const all = rows.map((r): Known => ({
    symbol: String(r.symbol), firstTrade: r.first_trade ? String(r.first_trade) : null,
    splits: (JSON.parse(String(r.splits)) as Split[]).map(({ date, ratio }) => ({ date, ratio })),
  }));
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
  if (!Array.isArray(all) || !all.length || !all.every(isKnown)) throw new Error("The list of splits has another form");
  const put = db.prepare("INSERT OR REPLACE INTO prices (symbol, outcome, bars, fetched_at, splits, first_trade) VALUES (?, 'ok', NULL, ?, ?, ?)");
  db.exec("BEGIN");
  for (const { symbol, firstTrade, splits } of all) put.run(symbol, now, JSON.stringify(splits), firstTrade);
  db.exec("COMMIT");
  return all.length;
}
