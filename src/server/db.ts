import { initLists } from "./watchlists.ts";
import { DatabaseSync } from "node:sqlite";
import { join } from "node:path";
import { DATA_DIR } from "./config.ts";
import { Limited } from "./fetch.ts";

export const db = new DatabaseSync(join(DATA_DIR, "stock-desk.sqlite"));
db.exec(`
  PRAGMA journal_mode = WAL;
  CREATE TABLE IF NOT EXISTS cache (key TEXT PRIMARY KEY, value TEXT NOT NULL, fetched_at INTEGER NOT NULL);
`);

const running = new Map<string, Promise<unknown>>();

/**
 * The cached value if younger than `maxAge` ms, else a fresh one. If fetching fails an old value
 * is used. Callers asking for the same key at once share one fetch.
 */
export async function cached<T>(key: string, maxAge: number, fetchValue: () => Promise<T>): Promise<T> {
  const hit = db.prepare("SELECT value, fetched_at FROM cache WHERE key = ?").get(key);
  if (hit && Date.now() - Number(hit.fetched_at) < maxAge) return JSON.parse(String(hit.value)) as T;
  const shared = running.get(key) as Promise<T> | undefined;
  // Whoever asked first may have asked too much; that isn't the others' fault, so they ask for themselves.
  if (shared) return shared.catch((error) => { if (error instanceof Limited) return cached(key, maxAge, fetchValue); throw error; });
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
  return job;
}

const STARTER = ["NVDA", "AAPL", "MSFT", "AMZN", "META", "GOOGL", "AVGO", "TSLA", "LLY", "COST", "NFLX", "PLTR"];

if (db.prepare("PRAGMA user_version").get()!.user_version === 0) {
  db.exec("BEGIN; CREATE TABLE IF NOT EXISTS watch (symbol TEXT PRIMARY KEY, position INTEGER NOT NULL)");
  const insert = db.prepare("INSERT OR IGNORE INTO watch VALUES (?, ?)");
  STARTER.forEach((symbol, position) => insert.run(symbol, position));
  db.exec("PRAGMA user_version = 1; COMMIT");
}
initLists(db);
