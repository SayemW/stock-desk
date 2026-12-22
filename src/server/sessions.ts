// Who has signed in, and in which browsers. Of a person it keeps Google's id and the name to show,
// never the e-mail address; of a session only the hash of what the browser holds.
import { createHash, randomBytes } from "node:crypto";
import type { DatabaseSync } from "node:sqlite";
import { deleteItems, together, wiping } from "./own.ts";
import { deleteLists, startLists } from "./watchlists.ts";

export interface Person {
  /** Our own number, never given twice. */
  id: number;
  name: string;
}

/** The one person of an app that runs without signing in. */
export const LOCAL: Person = { id: 0, name: "" };

/** A session's length in days, whether it is used or not. */
export const SESSION_DAYS = 60;
const DAY = 86_400_000;

const hashOf = (token: string) => createHash("sha256").update(token).digest("base64url");

export function initSessions(db: DatabaseSync) {
  db.exec(`
    CREATE TABLE IF NOT EXISTS people (id INTEGER PRIMARY KEY AUTOINCREMENT, google TEXT UNIQUE NOT NULL, name TEXT NOT NULL);
    CREATE TABLE IF NOT EXISTS sessions (hash TEXT PRIMARY KEY, person INTEGER NOT NULL, rule TEXT NOT NULL, ends INTEGER NOT NULL);
  `);
}

/** The number of who came; someone new gets one, and a first list. */
function numberOf(db: DatabaseSync, { google, name }: { google: string; name: string }): number {
  return together(db, () => {
    const known = db.prepare("SELECT id FROM people WHERE google = ?").get(google);
    if (known) {
      db.prepare("UPDATE people SET name = ? WHERE id = ?").run(name, known.id!);
      return Number(known.id);
    }
    const id = Number(db.prepare("INSERT INTO people (google, name) VALUES (?, ?)").run(google, name).lastInsertRowid);
    startLists(db, id);
    return id;
  });
}

/** Whether the account is still there: it may have been deleted since the request came in. */
export const isPerson = (db: DatabaseSync, id: number) => db.prepare("SELECT 1 FROM people WHERE id = ?").get(id) !== undefined;

/** Begins a session and returns what the browser is to keep. */
export function beginSession(db: DatabaseSync, who: { google: string; name: string }, rule: string, now = Date.now()): string {
  const token = randomBytes(32).toString("base64url");
  const id = numberOf(db, who);
  db.prepare("DELETE FROM sessions WHERE ends <= ? OR rule <> ?").run(now, rule);
  db.prepare("INSERT INTO sessions VALUES (?, ?, ?, ?)").run(hashOf(token), id, rule, now + SESSION_DAYS * DAY);
  return token;
}

/** Whose session it is; null if there is none, it has ended, or it began when others were invited. */
export function personOf(db: DatabaseSync, token: string, rule: string, now = Date.now()): Person | null {
  const row = db.prepare(`
    SELECT p.id, p.name FROM sessions s JOIN people p ON p.id = s.person WHERE s.hash = ? AND s.rule = ? AND s.ends > ?
  `).get(hashOf(token), rule, now);
  return row ? { id: Number(row.id), name: String(row.name) } : null;
}

export function endSession(db: DatabaseSync, token: string) {
  db.prepare("DELETE FROM sessions WHERE hash = ?").run(hashOf(token));
}

/** Removes a person with all they kept, and signs them out everywhere. */
export function forget(db: DatabaseSync, id: number) {
  wiping(db, () => {
    deleteLists(db, id);
    deleteItems(db, id);
    db.prepare("DELETE FROM sessions WHERE person = ?").run(id);
    db.prepare("DELETE FROM people WHERE id = ?").run(id);
  });
}
