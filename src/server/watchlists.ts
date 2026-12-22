// The lists of stocks. Each has an owner, who stands in every statement by itself.
import type { DatabaseSync } from "node:sqlite";
import { HttpError } from "./fetch.ts";
import type { Watchlist } from "../shared/types.ts";

/** What a new list-keeper begins with. */
export const STARTER = ["NVDA", "AAPL", "MSFT", "AMZN", "META", "GOOGL", "AVGO", "TSLA", "LLY", "COST", "NFLX", "PLTR"];
/** For one person: lists, and stocks in one. */
export const MOST = { lists: 100, stocks: 1000 };

/**
 * Gives each list an owner; those there are belong to 0, the person at home. The numbers of lists stay,
 * and the count goes on, so that no number is used again. The members are copied before the old table
 * goes, as they would be deleted with it.
 */
const WITH_OWNERS = `
  CREATE TABLE lists_new (
    id INTEGER PRIMARY KEY AUTOINCREMENT, owner INTEGER NOT NULL DEFAULT 0, name TEXT NOT NULL, name_key TEXT NOT NULL,
    UNIQUE(owner, name_key)
  );
  CREATE TABLE members_new (
    id INTEGER PRIMARY KEY, list_id INTEGER NOT NULL REFERENCES lists_new(id) ON DELETE CASCADE, symbol TEXT NOT NULL,
    UNIQUE(list_id, symbol)
  );
  INSERT INTO lists_new (id, name, name_key) SELECT id, name, name_key FROM watchlists;
  INSERT INTO members_new SELECT id, list_id, symbol FROM watchlist_members;
  DELETE FROM sqlite_sequence WHERE name = 'lists_new';
  INSERT INTO sqlite_sequence (name, seq) SELECT 'lists_new', seq FROM sqlite_sequence WHERE name = 'watchlists';
  DROP TABLE watchlist_members;
  DROP TABLE watchlists;
  ALTER TABLE lists_new RENAME TO watchlists;
  ALTER TABLE members_new RENAME TO watchlist_members;
  PRAGMA user_version = 3;
`;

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
    if (user_version <= 2) db.exec(WITH_OWNERS);
    db.exec("RELEASE migrate_watchlists");
  } catch (error) {
    db.exec("ROLLBACK TO migrate_watchlists; RELEASE migrate_watchlists");
    throw error;
  }
}

export function readLists(db: DatabaseSync, owner: number) {
  const lists = new Map<number, Watchlist>();
  for (const row of db
    .prepare(
      `
    SELECT l.id, l.name, m.symbol FROM watchlists l
    LEFT JOIN watchlist_members m ON m.list_id = l.id
    WHERE l.owner = ?
    ORDER BY l.id, m.id
  `,
    )
    .iterate(owner)) {
    const id = Number(row.id),
      name = String(row.name),
      symbol = row.symbol;
    if (!lists.has(id)) lists.set(id, { id, name, symbols: [] });
    if (symbol !== null) lists.get(id)!.symbols.push(String(symbol));
  }
  return [...lists.values()];
}

export function createList(db: DatabaseSync, owner: number, name: string) {
  name = name.trim();
  if (!name) throw new Error("Enter a watchlist name");
  if (Number(db.prepare("SELECT count(*) AS n FROM watchlists WHERE owner = ?").get(owner)!.n) >= MOST.lists) throw new HttpError(413, `No more than ${MOST.lists} lists can be kept`);
  return Number(
    db.prepare("INSERT INTO watchlists(owner, name, name_key) VALUES (?, ?, ?)").run(owner, name, name.toLowerCase()).lastInsertRowid,
  );
}

/** The first list of someone new. */
export function startLists(db: DatabaseSync, owner: number) {
  const id = createList(db, owner, "Watchlist");
  for (const symbol of STARTER) setMember(db, owner, id, symbol, true);
}

export function renameList(db: DatabaseSync, owner: number, id: number, name: string) {
  name = name.trim();
  if (!name) throw new Error("Enter a watchlist name");
  return db.prepare("UPDATE watchlists SET name = ?, name_key = ? WHERE id = ? AND owner = ?").run(name, name.toLowerCase(), id, owner)
    .changes;
}

export function deleteList(db: DatabaseSync, owner: number, id: number) {
  return db.prepare("DELETE FROM watchlists WHERE id = ? AND owner = ?").run(id, owner).changes;
}

export function deleteLists(db: DatabaseSync, owner: number) {
  db.prepare("DELETE FROM watchlists WHERE owner = ?").run(owner);
}

/** 0 where the person has no such list. */
export function setMember(db: DatabaseSync, owner: number, id: number, symbol: string, included: boolean) {
  symbol = symbol.trim().toUpperCase();
  if (!symbol) throw new Error("Select a symbol");
  if (!included) {
    return db.prepare("DELETE FROM watchlist_members WHERE symbol = ? AND list_id = (SELECT id FROM watchlists WHERE id = ? AND owner = ?)").run(symbol, id, owner).changes;
  }
  if (Number(db.prepare("SELECT count(*) AS n FROM watchlist_members WHERE list_id = ?").get(id)!.n) >= MOST.stocks) throw new HttpError(413, `A list has room for ${MOST.stocks} stocks`);
  return db.prepare(`INSERT INTO watchlist_members(list_id, symbol) SELECT id, ? FROM watchlists WHERE id = ? AND owner = ?
    ON CONFLICT(list_id, symbol) DO NOTHING`).run(symbol, id, owner).changes;
}

/** All of it or, where something can't be done, nothing. */
function together(db: DatabaseSync, act: () => void) {
  db.exec("SAVEPOINT members");
  try {
    act();
    db.exec("RELEASE members");
  } catch (error) {
    db.exec("ROLLBACK TO members; RELEASE members");
    throw error;
  }
}

export function setMembers(db: DatabaseSync, owner: number, id: number, symbols: readonly string[], included: boolean) {
  together(db, () => { for (const symbol of symbols) setMember(db, owner, id, symbol, included); });
}

/** Puts these at the beginning of the list, in this order; what else it has stays behind them. */
export function putFirst(db: DatabaseSync, owner: number, id: number, symbols: readonly string[]) {
  const others = readLists(db, owner).find((l) => l.id === id)?.symbols ?? [];
  together(db, () => {
    for (const symbol of others) setMember(db, owner, id, symbol, false);
    for (const symbol of new Set([...symbols, ...others])) setMember(db, owner, id, symbol, true);
  });
}
