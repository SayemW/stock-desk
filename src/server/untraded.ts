// Which stocks didn't trade on the newest day, by the source's own word. That a day came empty says nothing: for some hours of the
// night Yahoo leaves it out for stocks that traded, too, and one taken for the other would stay without it until the next close.
import { db } from "./db.ts";

/** `first` and `last`: when the source said so, in ms. */
db.exec("CREATE TABLE IF NOT EXISTS untraded (symbol TEXT PRIMARY KEY, day TEXT NOT NULL, first INTEGER NOT NULL, last INTEGER NOT NULL) WITHOUT ROWID");
const NOTE = db.prepare(`INSERT INTO untraded VALUES (?1, ?2, ?3, ?3) ON CONFLICT (symbol) DO UPDATE SET
  first = CASE WHEN day = excluded.day THEN first ELSE excluded.first END, day = excluded.day, last = excluded.last`);
const FORGET = db.prepare("DELETE FROM untraded WHERE symbol = ?");

/** So long after the first answer another has to say the same, as Yahoo's word on the last trade may lag, too. Less than the time between two looks. */
const APART = 50 * 60_000;

/** The source names an earlier day than `day` for the stock's last trade. */
export const noteUntraded = (symbol: string, day: string, now: number) => void NOTE.run(symbol, day, now);
export const forgetUntraded = (symbol: string) => void FORGET.run(symbol);

/**
 * On an ordinary day three in a hundred stocks don't trade. Where more than one in ten of all are said not to have, the source's word on
 * the last trade is itself behind, and none of them is believed. A few are, however small the list.
 */
const MOST = 0.1, FEW = 20;
function isBelieved(day: string): boolean {
  const { said, all } = db.prepare("SELECT (SELECT count(*) FROM untraded WHERE day = ?) AS said, (SELECT count(*) FROM prices) AS [all]").get(day)!;
  return Number(said) <= Math.max(FEW, MOST * Number(all));
}

const symbolsOn = (day: string, apart: number) => new Set(isBelieved(day)
  ? db.prepare("SELECT symbol FROM untraded WHERE day = ? AND last - first >= ?").all(day, apart).map((r) => String(r.symbol)) : []);
/** Those that didn't trade on `day` as far as is known. */
export const untradedOn = (day: string) => symbolsOn(day, 0);
/** Those of which it's settled, and that needn't be asked for again. */
export const surelyUntraded = (day: string) => symbolsOn(day, APART);
