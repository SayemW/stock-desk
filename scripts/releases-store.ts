// What is kept of the adjusted earnings beside the readings themselves: which companies failed.
import type { DatabaseSync } from "node:sqlite";
import { db } from "../src/server/db.ts";
import { outcomes } from "../src/server/adjusted.ts";
import type { Outcome } from "./releases-carry-on.ts";

// So that they are tried after those that haven't been read at all.
db.exec("CREATE TABLE IF NOT EXISTS adjusted_failed (symbol TEXT PRIMARY KEY)");

export const noteFailed = (symbol: string): void => { db.prepare("INSERT OR IGNORE INTO adjusted_failed VALUES (?)").run(symbol); };

/** How each company stands. One that was read after it had failed counts as read. */
export const standing = (): Map<string, Outcome> =>
  new Map<string, Outcome>([...db.prepare("SELECT symbol FROM adjusted_failed").all().map((row) => [String(row.symbol), "failed"] as const), ...outcomes()]);

/** Takes over from another store the companies that this one has nothing of; says how many. */
export function takeOver(from: string, to: DatabaseSync = db): number {
  to.prepare("ATTACH ? AS other").run(from);
  try {
    if (!to.prepare("SELECT 1 FROM other.sqlite_master WHERE name = 'adjusted'").get()) return 0;
    const columns = "symbol, reader, latest, data, checked_at";
    return Number(to.prepare(`INSERT OR IGNORE INTO main.adjusted (${columns}) SELECT ${columns} FROM other.adjusted`).run().changes);
  } finally {
    to.exec("DETACH other");
  }
}
