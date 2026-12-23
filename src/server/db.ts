import { markHistory } from "./desk-clock.ts";
import { DatabaseSync } from "node:sqlite";
import { join } from "node:path";
import { DATA_DIR } from "./config.ts";
import { Limited } from "./fetch.ts";
import { initOwn } from "./own.ts";
import { initLists, STARTER } from "./watchlists.ts";

export const db = new DatabaseSync(join(DATA_DIR, "stock-desk.sqlite"));
db.exec(`
  PRAGMA journal_mode = WAL;
  CREATE TABLE IF NOT EXISTS cache (key TEXT PRIMARY KEY, value TEXT NOT NULL, fetched_at INTEGER NOT NULL);
`);

/**
 * What the stocks are counted by, kept in an index of its own: in the table it lies behind years of
 * prices, and counting would read through all of them.
 */
const COUNTED = { prices: "symbol, outcome, fetched_at, reading", companies: "symbol, outcome" };

/** Makes that index unless the table has it. The time in its name: the table that takes this one's place has one, too. */
export function countable(kind: keyof typeof COUNTED, table: string = kind): void {
  if (db.prepare(`PRAGMA index_list(${table})`).all().some((i) => String(i.name).startsWith(`${kind}_counted`))) return;
  db.exec(`CREATE INDEX ${kind}_counted_${Date.now()} ON ${table} (${COUNTED[kind]})`);
}

const running = new Map<string, Promise<unknown>>();

/** What was cached last under a key, whatever its age; null without any. */
export function lastCached<T>(key: string): T | null {
  const row = db.prepare("SELECT value FROM cache WHERE key = ?").get(key);
  return row ? JSON.parse(String(row.value)) as T : null;
}

/**
 * The cached value if younger than `maxAge` ms, else a fresh one. If fetching fails an old value
 * is used. Callers asking for the same key at once share one fetch.
 */
export async function cached<T>(key: string, maxAge: number, fetchValue: () => Promise<T>): Promise<T> {
  const chart = key.startsWith("history:2:");
  const hit = db.prepare("SELECT value, fetched_at FROM cache WHERE key = ?").get(key);
  if (hit && Date.now() - Number(hit.fetched_at) < maxAge) {
    const value = JSON.parse(String(hit.value)) as T;
    return chart ? markHistory("hit", Promise.resolve(value)) : value;
  }
  const shared = running.get(key) as Promise<T> | undefined;
  // Whoever asked first may have asked too much; that isn't the others' fault, so they ask for themselves.
  if (shared) return (chart ? markHistory("shared", shared) : shared).catch((error) => { if (error instanceof Limited) return cached(key, maxAge, fetchValue); throw error; });
  const job = fetchValue()
    .then((value) => {
      db.prepare("INSERT OR REPLACE INTO cache VALUES (?, ?, ?)").run(key, JSON.stringify(value), Date.now());
      return value;
    })
    .catch((error) => {
      if (hit) return JSON.parse(String(hit.value)) as T;
      throw error;
    })
    .finally(() => running.delete(key));
  running.set(key, job);
  return chart ? markHistory("download", job) : job;
}

if (db.prepare("PRAGMA user_version").get()!.user_version === 0) {
  db.exec("BEGIN; CREATE TABLE IF NOT EXISTS watch (symbol TEXT PRIMARY KEY, position INTEGER NOT NULL)");
  const insert = db.prepare("INSERT OR IGNORE INTO watch VALUES (?, ?)");
  STARTER.forEach((symbol, position) => insert.run(symbol, position));
  db.exec("PRAGMA user_version = 1; COMMIT");
}
initLists(db);
initOwn(db);
