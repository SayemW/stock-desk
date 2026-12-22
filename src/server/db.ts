import { DatabaseSync } from "node:sqlite";
import { join } from "node:path";
import { DATA_DIR } from "./config.ts";

const db = new DatabaseSync(join(DATA_DIR, "stock-desk.sqlite"));
db.exec(`
  PRAGMA journal_mode = WAL;
  CREATE TABLE IF NOT EXISTS cache (key TEXT PRIMARY KEY, value TEXT NOT NULL, fetched_at INTEGER NOT NULL);
  CREATE TABLE IF NOT EXISTS watch (symbol TEXT PRIMARY KEY, position INTEGER NOT NULL);
`);

const running = new Map<string, Promise<unknown>>();

/**
 * The cached value if younger than `maxAge` ms, else a fresh one. If fetching fails an old value
 * is used. Callers asking for the same key at once share one fetch.
 */
export async function cached<T>(key: string, maxAge: number, fetchValue: () => Promise<T>): Promise<T> {
  const hit = db.prepare("SELECT value, fetched_at FROM cache WHERE key = ?").get(key);
  if (hit && Date.now() - Number(hit.fetched_at) < maxAge) return JSON.parse(String(hit.value)) as T;
  let job = running.get(key) as Promise<T> | undefined;
  if (!job) {
    job = fetchValue()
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
  }
  return job;
}

const STARTER = ["NVDA", "AAPL", "MSFT", "AMZN", "META", "GOOGL", "AVGO", "TSLA", "LLY", "COST", "NFLX", "PLTR"];

export function watchList(): string[] {
  return db.prepare("SELECT symbol FROM watch ORDER BY position").all().map((r) => String(r.symbol));
}

export function addToWatch(symbol: string): void {
  db.prepare("INSERT OR IGNORE INTO watch SELECT ?, coalesce(max(position), 0) + 1 FROM watch").run(symbol);
}

export function removeFromWatch(symbol: string): void {
  db.prepare("DELETE FROM watch WHERE symbol = ?").run(symbol);
}

// Only a brand new database gets the starter list, so an emptied list stays empty.
if (db.prepare("PRAGMA user_version").get()!.user_version === 0) {
  STARTER.forEach(addToWatch);
  db.exec("PRAGMA user_version = 1");
}
