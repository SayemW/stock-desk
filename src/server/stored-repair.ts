// Puts prices right that were stored before the app knew how, without downloading them again.
import { db } from "./db.ts";
// Makes the table.
import "./bulk.ts";
import { CORRECTIONS } from "../shared/corrections.ts";
import { giveWay } from "./give-way.ts";
import { PRICE_READING, repaired } from "./yahoo.ts";
import type { Bar, Split } from "../shared/types.ts";

/** Rows written at a time; one by one would be slower, all at once would hold up requests. */
const BATCH = 50;

/**
 * Whether the days before a split now in the table were left out when nobody knew its ratio. Only a
 * whole download brings them back, so such prices stay marked as old, and `keptPrices` won't add to them.
 */
const daysMissing = (symbol: string, bars: readonly Bar[]) =>
  CORRECTIONS.some((c) => c.symbol === symbol && c.date === bars[0]?.time);

function repairRow(symbol: string): boolean {
  const row = db.prepare("SELECT bars, splits FROM prices WHERE symbol = ? AND bars IS NOT NULL").get(symbol);
  if (!row) return false;
  const bars = JSON.parse(String(row.bars)) as Bar[];
  if (daysMissing(symbol, bars)) return false;
  const splits = row.splits ? (JSON.parse(String(row.splits)) as Split[]) : [];
  const after = repaired({ symbol, bars, splits, firstTradeDate: null, fetchedAt: "" });
  const text = JSON.stringify(after.bars), listed = JSON.stringify(after.splits);
  const changed = text !== row.bars || listed !== JSON.stringify(splits);
  if (changed) db.prepare("UPDATE prices SET bars = ?, splits = ?, reading = ? WHERE symbol = ?").run(text, listed, PRICE_READING, symbol);
  else db.prepare("UPDATE prices SET reading = ? WHERE symbol = ?").run(PRICE_READING, symbol);
  return changed;
}

/** Repairs what was stored under other rules, once. Returns the symbols whose prices changed. */
export async function repairStored(): Promise<string[]> {
  // Also those without prices, a few hundred: telling them apart here would read through all prices.
  const due = db.prepare("SELECT symbol FROM prices WHERE reading IS NOT ?").all(PRICE_READING).map((r) => String(r.symbol));
  const changed: string[] = [];
  const pause = giveWay();
  for (let i = 0; i < due.length; i += BATCH) {
    db.exec("BEGIN IMMEDIATE");
    try {
      changed.push(...due.slice(i, i + BATCH).filter(repairRow));
      db.exec("COMMIT");
    } catch (error) {
      db.exec("ROLLBACK");
      throw error;
    }
    await pause();
  }
  if (changed.length) console.log(`Old prices put right for ${changed.length} stocks: ${changed.join(" ")}.`);
  return changed;
}
