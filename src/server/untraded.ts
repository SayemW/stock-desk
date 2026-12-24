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

const symbolsOf = (rows: Record<string, unknown>[]) => new Set(rows.map((r) => String(r.symbol)));
/** Those that didn't trade on `day` as far as is known. */
export const untradedOn = (day: string) => symbolsOf(db.prepare("SELECT symbol FROM untraded WHERE day = ?").all(day));
/** Those of which it's settled, and that needn't be asked for again. */
export const surelyUntraded = (day: string) => symbolsOf(db.prepare("SELECT symbol FROM untraded WHERE day = ? AND last - first >= ?").all(day, APART));
