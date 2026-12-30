// The splits from before the five years of prices that are read. Earnings of long ago need them, and nothing else
// does: so they are kept apart, asked for once, and only `everySplit` puts the two together.
import { bulkSplits, storedHistory } from "./bulk.ts";
import { db } from "./db.ts";
import { HttpError } from "./fetch.ts";
import { SPLIT_YEARS } from "./yahoo.ts";
import { isCut } from "../shared/catch-up.ts";
import { withoutKnown } from "../shared/later-splits.ts";
import type { Split } from "../shared/types.ts";

// `first_trade` tells when a symbol has become another company's.
db.exec(`CREATE TABLE IF NOT EXISTS old_splits
  (symbol TEXT PRIMARY KEY, first_trade TEXT, splits TEXT NOT NULL, asked TEXT NOT NULL)`);

/** The splits known of a stock, oldest first. */
export interface KnownSplits {
  splits: Split[];
  /** There where those before this day couldn't be had. What was filed per share before it can't be put on today's shares. */
  since?: string;
}

const dayOf = (now: number) => new Date(now).toISOString().slice(0, 10);
const byDate = (a: Split, b: Split) => a.date.localeCompare(b.date);
const yearsBefore = (day: string, years: number) => `${Number(day.slice(0, 4)) - years}${day.slice(4)}`;

function keptOf(symbol: string, firstTrade: string | null, since: string): Split[] | null {
  const row = db.prepare("SELECT first_trade, splits, asked FROM old_splits WHERE symbol = ?").get(symbol);
  // One asked for so long ago would leave out the splits between then and the five years.
  return row && row.first_trade === firstTrade && String(row.asked) >= since ? (JSON.parse(String(row.splits)) as Split[]) : null;
}

/** After a refusal Yahoo is left alone for so long, in ms: thousands may want to ask. */
const REST = 15 * 60_000;
let resume = 0;

/** Whether a stock's prices know a split that isn't among those its figures were read with. Not one that has just passed the five years: `everySplit` takes those from Yahoo's older ones. */
export function lacksSplit(symbol: string, read: readonly Split[], now = Date.now()): boolean {
  const since = yearsBefore(dayOf(now), SPLIT_YEARS);
  return withoutKnown(bulkSplits(symbol), read).some((s) => s.date >= since);
}

type Ask = (symbol: string) => Promise<Split[]>;

/** Null where they can't be had just now. */
async function asked(symbol: string, ask: Ask, now: number): Promise<Split[] | null> {
  if (now < resume) return null;
  return ask(symbol).catch((error: unknown) => {
    if (error instanceof HttpError && error.status === 429) resume = now + REST;
    return null;
  });
}

/**
 * All splits of a stock. Yahoo is asked for those before the stored prices' five years only if they aren't kept yet, and for
 * those since where it cut the prices short: such an answer has only the splits of its own days.
 */
export async function everySplit(symbol: string, ask: Ask, now = Date.now()): Promise<KnownSplits> {
  const today = dayOf(now), since = yearsBefore(today, SPLIT_YEARS), recent = bulkSplits(symbol), first = cutAt(symbol);
  const firstTrade = (db.prepare("SELECT first_trade AS day FROM prices WHERE symbol = ?").get(symbol)?.day ?? null) as string | null;
  if (firstTrade && firstTrade >= since && !first) return { splits: recent };
  let old = keptOf(symbol, firstTrade, since);
  // Where prices are cut short, an answer over all years can lack some too. So each day's is put together with what is kept.
  const found = !old || first ? await asked(symbol, ask, now) : null;
  if (found) {
    old = [...withoutKnown(old ?? [], found), ...found].sort(byDate);
    db.prepare("INSERT OR REPLACE INTO old_splits VALUES (?, ?, ?, ?)").run(symbol, firstTrade, JSON.stringify(old), today);
  }
  if (!old) return { splits: recent, since };
  // Of the five years the stored ones are right: some that Yahoo lists there have been put right since.
  const all = [...old.filter((s) => s.date < since), ...recent.filter((s) => s.date >= since)];
  return { splits: first ? withThose(all, old, first) : all };
}

/** The first day of prices that were cut short; null for whole ones. */
function cutAt(symbol: string): string | null {
  const prices = storedHistory(symbol);
  return prices && isCut(prices.bars, prices.firstTradeDate) ? prices.bars[0]!.time : null;
}

/** The splits `found`, and those of `others` from before the day `first` that aren't among them. */
const withThose = (found: readonly Split[], others: readonly Split[], first: string): Split[] =>
  [...withoutKnown(others, found).filter((s) => s.date < first), ...found].sort(byDate);

/** The splits `found`, and with prices that were cut short those from before their first day that the figures were `known` to be read with. */
export function withLost(symbol: string, found: Split[], known: readonly Split[]): Split[] {
  const first = known.length ? cutAt(symbol) : null;
  return first ? withThose(found, known, first) : found;
}
