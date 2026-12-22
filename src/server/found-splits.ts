// Reverse splits that Yahoo doesn't list, found on their first day and remembered: only then does Yahoo
// give the close before on the new share count. Later it can't be told how large the split was.
import { newYork, sessionBefore } from "../shared/calendar.ts";
import { splitSince } from "../shared/live.ts";
import type { History } from "../shared/types.ts";
import { db } from "./db.ts";

db.exec(`CREATE TABLE IF NOT EXISTS found_splits
  (symbol TEXT NOT NULL, date TEXT NOT NULL, ratio REAL NOT NULL, jump REAL NOT NULL, PRIMARY KEY (symbol, date))`);

/** How far, as a logarithm, the jump in the prices may be from the ratio: a stock moves on such a day too. */
const FITS = 0.5;

/** Those of a stock, as rows for `corrected`. */
export const foundSplits = (symbol: string) =>
  db.prepare("SELECT date, ratio, jump FROM found_splits WHERE symbol = ?").all(symbol)
    .map((row) => ({ symbol, date: String(row.date), ratio: Number(row.ratio), jump: Number(row.jump) }));

/** The symbols with one on a day. */
export const foundOn = (day: string) =>
  db.prepare("SELECT symbol FROM found_splits WHERE date = ? ORDER BY symbol").all(day).map((row) => String(row.symbol));

/**
 * For prices as Yahoo gave them, whose latest day the repair can't explain: remembers the split that
 * day began with, and says whether there was one. `previousClose` asks Yahoo for the close before that day.
 */
export async function findSplit({ symbol, bars }: History, previousClose: () => Promise<number | null>, now = Date.now()): Promise<boolean> {
  const last = bars.at(-1), before = bars.at(-2);
  if (!last || !before || last.partial || last.time !== newYork(now).day) return false;
  // With a day missing between, the two closes are of different days, and the ratio would be wrong.
  if (before.time !== sessionBefore(last.time)) return false;
  const close = await previousClose();
  const shares = close ? splitSince(before.close, close) : 1, jump = last.open / before.close;
  if (shares < 2 || !Number.isInteger(shares) || Math.abs(Math.log(jump / shares)) > FITS) return false;
  // A later look the same evening may find a corrected opening price, and so another jump.
  db.prepare("INSERT OR REPLACE INTO found_splits VALUES (?, ?, ?, ?)").run(symbol, last.time, 1 / shares, jump);
  return true;
}
