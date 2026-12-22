import type { DatabaseSync } from "node:sqlite";
import type { Watchlist } from "../shared/types.ts";
export function initLists(db: DatabaseSync) {
  db.exec("SAVEPOINT migrate_watchlists");
  try {
    const user_version = Number(db.prepare("PRAGMA user_version").get()!.user_version);
    if (user_version < 1) throw new Error("Initialize the starter list first");
    if (user_version === 1) {
      db.exec(`
        CREATE TABLE IF NOT EXISTS watchlists (
          id INTEGER PRIMARY KEY AUTOINCREMENT,
          name TEXT NOT NULL,
          name_key TEXT UNIQUE NOT NULL
        );
        CREATE TABLE IF NOT EXISTS watchlist_members (
          id INTEGER PRIMARY KEY,
          list_id INTEGER NOT NULL REFERENCES watchlists(id) ON DELETE CASCADE,
          symbol TEXT NOT NULL,
          UNIQUE(list_id, symbol)
        );
        INSERT INTO watchlists(name, name_key) VALUES ('Watchlist', 'watchlist');
        INSERT INTO watchlist_members(list_id, symbol)
          SELECT (SELECT id FROM watchlists WHERE name_key = 'watchlist'), symbol
          FROM watch ORDER BY position, rowid;
        DROP TABLE watch;
        PRAGMA user_version = 2;
      `);
    }
    db.exec("RELEASE migrate_watchlists");
  } catch (error) {
    db.exec("ROLLBACK TO migrate_watchlists; RELEASE migrate_watchlists");
    throw error;
  }
}

export function readLists(db: DatabaseSync) {
  const lists = new Map<number, Watchlist>();
  for (const row of db
    .prepare(
      `
    SELECT l.id, l.name, m.symbol FROM watchlists l
    LEFT JOIN watchlist_members m ON m.list_id = l.id
    ORDER BY l.id, m.id
  `,
    )
    .iterate()) {
    const id = Number(row.id),
      name = String(row.name),
      symbol = row.symbol;
    if (!lists.has(id)) lists.set(id, { id, name, symbols: [] });
    if (symbol !== null) lists.get(id)!.symbols.push(String(symbol));
  }
  return [...lists.values()];
}

export function createList(db: DatabaseSync, name: string) {
  name = name.trim();
  if (!name) throw new Error("Enter a watchlist name");
  return Number(
    db.prepare("INSERT INTO watchlists(name, name_key) VALUES (?, ?)").run(name, name.toLowerCase()).lastInsertRowid,
  );
}

export function renameList(db: DatabaseSync, id: number, name: string) {
  name = name.trim();
  if (!name) throw new Error("Enter a watchlist name");
  return db.prepare("UPDATE watchlists SET name = ?, name_key = ? WHERE id = ?").run(name, name.toLowerCase(), id)
    .changes;
}

export function deleteList(db: DatabaseSync, id: number) {
  return db.prepare("DELETE FROM watchlists WHERE id = ?").run(id).changes;
}

export function setMember(db: DatabaseSync, id: number, symbol: string, included: boolean) {
  symbol = symbol.trim().toUpperCase();
  if (!symbol) throw new Error("Select a symbol");
  return db
    .prepare(
      included
        ? "INSERT INTO watchlist_members(list_id, symbol) VALUES (?, ?) ON CONFLICT(list_id, symbol) DO NOTHING"
        : "DELETE FROM watchlist_members WHERE list_id = ? AND symbol = ?",
    )
    .run(id, symbol).changes;
}
