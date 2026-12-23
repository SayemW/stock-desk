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

/** The releases' tables that figures of the newest quarter are read from. The same words as in src/server/release-statements.ts. */
const STATEMENTS = "CREATE TABLE IF NOT EXISTS main.release_statements (url TEXT PRIMARY KEY, tables BLOB NOT NULL) WITHOUT ROWID";

/**
 * Takes over from another store the companies that this one has nothing of or has looked at longer ago, as after a
 * long run that has read some once more, and the releases' tables; says how many companies.
 */
export function takeOver(from: string, to: DatabaseSync = db): number {
  to.prepare("ATTACH ? AS other").run(from);
  try {
    const has = (table: string) => to.prepare("SELECT 1 FROM other.sqlite_master WHERE name = ?").get(table);
    if (has("release_statements")) {
      to.exec(STATEMENTS);
      to.exec("INSERT OR IGNORE INTO main.release_statements (url, tables) SELECT url, tables FROM other.release_statements");
    }
    if (!has("adjusted")) return 0;
    const columns = "symbol, reader, latest, data, checked_at";
    return Number(to.prepare(`INSERT INTO main.adjusted (${columns}) SELECT ${columns} FROM other.adjusted WHERE true
      ON CONFLICT (symbol) DO UPDATE SET reader = excluded.reader, latest = excluded.latest, data = excluded.data, checked_at = excluded.checked_at
      WHERE excluded.reader >= adjusted.reader AND excluded.checked_at > adjusted.checked_at`).run().changes);
  } finally {
    to.exec("DETACH other");
  }
}
