// What each person keeps, besides the lists: notes, flags, drawn lines, screens, alerts, layouts and
// settings. The server doesn't look into them. The owner stands in every statement by itself.
import type { DatabaseSync } from "node:sqlite";
import { HttpError } from "./fetch.ts";

export const KINDS = ["screen", "star", "alert", "note", "lines", "flag", "layout", "arrangement", "setting", "part"] as const;
export type Kind = (typeof KINDS)[number];

export interface Item {
  kind: Kind;
  /** The symbol, name, id or key it's about. */
  item: string;
  /** Null for a deleted one. */
  value: unknown;
}
export interface Changes {
  /** To ask with the next time, as `since`. */
  now: number;
  /** These are all there are, not only what changed. */
  whole: boolean;
  items: (Item & { changed: number })[];
}

export const LIMITS = {
  /** Characters of one item's name, and of its value as JSON. */
  name: 200, value: 64_000,
  /** Items of one kind, and characters of all values together, a person. */
  items: 2000, all: 5_000_000,
  /** Marks of deleted items. */
  marks: 5000,
};
/** After this long, in ms, the mark of a deleted item goes. */
const MARK_KEPT = 365 * 86_400_000;

/** `size` stands before `value`, so that adding sizes up doesn't read the values. */
export function initOwn(db: DatabaseSync) {
  db.exec(`
    CREATE TABLE IF NOT EXISTS own (
      owner INTEGER NOT NULL, kind TEXT NOT NULL, item TEXT NOT NULL, changed INTEGER NOT NULL, size INTEGER NOT NULL, value TEXT,
      PRIMARY KEY (owner, kind, item)
    );
    CREATE INDEX IF NOT EXISTS own_changed ON own (owner, changed);
    CREATE TABLE IF NOT EXISTS own_forgotten (owner INTEGER PRIMARY KEY, until INTEGER NOT NULL);
  `);
}

/** All of `work` or nothing of it, also within another one. */
export function together<T>(db: DatabaseSync, work: () => T): T {
  db.exec("SAVEPOINT together");
  try {
    const result = work();
    db.exec("RELEASE together");
    return result;
  } catch (error) {
    db.exec("ROLLBACK TO together; RELEASE together");
    throw error;
  }
}

/**
 * `together`, and what is deleted or replaced in it is overwritten in the file too. Not for everything
 * the app does: the daily data would take much longer to replace.
 */
export function wiping<T>(db: DatabaseSync, work: () => T): T {
  db.exec("PRAGMA secure_delete = ON");
  try {
    return together(db, work);
  } finally {
    db.exec("PRAGMA secure_delete = OFF");
  }
}

const one = (db: DatabaseSync, sql: string, ...values: (string | number)[]) => Number(Object.values(db.prepare(sql).get(...values) ?? {})[0] ?? 0);

/** The latest change of a person's things, also of those whose marks are gone. */
const latest = (db: DatabaseSync, owner: number) =>
  Math.max(one(db, "SELECT max(changed) FROM own WHERE owner = ?", owner), one(db, "SELECT until FROM own_forgotten WHERE owner = ?", owner));

/** The time, but later than any change before, so that `since` can't miss one. */
const tick = (db: DatabaseSync, owner: number, now: number) => Math.max(now, latest(db, owner) + 1);

/** What was sent, in the shape it's kept in; an error for anything else. */
export function checked(kind: unknown, item: unknown, value: unknown): { kind: Kind; item: string; text: string } {
  if (!KINDS.includes(kind as Kind)) throw new HttpError(404, "Nothing of that kind is kept");
  if (typeof item !== "string" || !item || item.length > LIMITS.name) throw new HttpError(400, `A name has 1 to ${LIMITS.name} characters`);
  if (value === null || value === undefined) throw new HttpError(400, "There is nothing to keep");
  const text = JSON.stringify(value);
  if (text.length > LIMITS.value) throw new HttpError(413, "This is too long to be kept");
  return { kind: kind as Kind, item, text };
}

function withinLimits(db: DatabaseSync, owner: number, kinds: Iterable<Kind>) {
  for (const kind of kinds) {
    if (one(db, "SELECT count(*) FROM own WHERE owner = ? AND kind = ? AND value IS NOT NULL", owner, kind) > LIMITS.items) {
      throw new HttpError(413, `No more than ${LIMITS.items} of a kind can be kept. Delete some first.`);
    }
  }
  if (one(db, "SELECT sum(size) FROM own WHERE owner = ?", owner) > LIMITS.all) throw new HttpError(413, "There is no more room. Delete something first.");
}

/** Keeps one item, in place of what it was. */
export function keep(db: DatabaseSync, owner: number, given: { kind: unknown; item: unknown; value: unknown }, now = Date.now()): { changed: number } {
  const { kind, item, text } = checked(given.kind, given.item, given.value);
  return wiping(db, () => {
    const changed = tick(db, owner, now);
    db.prepare(`INSERT INTO own (owner, kind, item, changed, size, value) VALUES (?, ?, ?, ?, ?, ?)
      ON CONFLICT (owner, kind, item) DO UPDATE SET changed = excluded.changed, size = excluded.size, value = excluded.value`)
      .run(owner, kind, item, changed, text.length, text);
    withinLimits(db, owner, [kind]);
    return { changed };
  });
}

/** Lets go of the oldest marks. A browser that last asked before them has to be told everything. */
function forgetMarks(db: DatabaseSync, owner: number, now: number) {
  const surplus = db.prepare("SELECT changed FROM own WHERE owner = ? AND value IS NULL ORDER BY changed DESC LIMIT 1 OFFSET ?").get(owner, LIMITS.marks);
  const until = Math.max(now - MARK_KEPT, Number(surplus?.changed ?? 0));
  const gone = one(db, "SELECT max(changed) FROM own WHERE owner = ? AND value IS NULL AND changed <= ?", owner, until);
  if (!gone) return;
  db.prepare("DELETE FROM own WHERE owner = ? AND value IS NULL AND changed <= ?").run(owner, gone);
  db.prepare("INSERT INTO own_forgotten VALUES (?, ?) ON CONFLICT (owner) DO UPDATE SET until = max(until, excluded.until)").run(owner, gone);
}

/** Deletes one item, and leaves a mark, or another browser would bring it back. */
export function drop(db: DatabaseSync, owner: number, kind: string, item: string, now = Date.now()): { changed: number } {
  return wiping(db, () => {
    const changed = tick(db, owner, now);
    const { changes } = db.prepare("UPDATE own SET changed = ?, size = 0, value = NULL WHERE owner = ? AND kind = ? AND item = ? AND value IS NOT NULL").run(changed, owner, kind, item);
    if (!changes) return { changed: latest(db, owner) };
    forgetMarks(db, owner, now);
    return { changed };
  });
}

/** Many at once: keeps the items in place of what they were, and deletes those whose value is null. What there's no room for is left out. */
export function change(db: DatabaseSync, owner: number, items: readonly { kind: unknown; item: unknown; value: unknown }[], now = Date.now()) {
  const left: { kind: string; item: string; error: string }[] = [], gone = items.filter((i) => i.value === null), others = items.filter((i) => i.value !== null);
  // Something that can't be kept at all is a mistake, and then nothing is changed.
  for (const { kind, item, value } of others) checked(kind, item, value);
  together(db, () => {
    // First what is deleted, which makes room.
    for (const { kind, item } of gone) drop(db, owner, String(kind), String(item), now);
    for (const given of others) {
      try { keep(db, owner, given, now); }
      catch (error) {
        if (!(error instanceof HttpError)) throw error;
        left.push({ kind: String(given.kind), item: String(given.item), error: error.message });
      }
    }
  });
  return { left };
}

/** What changed after `since`, oldest first; everything there is where that can't be told, or without it. */
export function changes(db: DatabaseSync, owner: number, since = 0): Changes {
  const now = latest(db, owner);
  // A time that hasn't been given out yet is from before a copy was put back.
  const whole = !since || since > now || since < one(db, "SELECT until FROM own_forgotten WHERE owner = ?", owner);
  const rows = db.prepare(`SELECT kind, item, value, changed FROM own WHERE owner = ? AND changed > ?${whole ? " AND value IS NOT NULL" : ""} ORDER BY changed, kind, item`)
    .all(owner, whole ? 0 : since);
  return {
    now, whole,
    items: rows.map((r) => ({ kind: r.kind as Kind, item: String(r.item), value: r.value === null ? null : JSON.parse(String(r.value)) as unknown, changed: Number(r.changed) })),
  };
}

/** Takes along what a browser has: only what was never kept here, deleted things included. All or nothing. */
export function take(db: DatabaseSync, owner: number, items: readonly { kind: unknown; item: unknown; value: unknown }[], now = Date.now()) {
  const all = items.map(({ kind, item, value }) => checked(kind, item, value));
  together(db, () => {
    const changed = tick(db, owner, now);
    const insert = db.prepare("INSERT INTO own (owner, kind, item, changed, size, value) VALUES (?, ?, ?, ?, ?, ?) ON CONFLICT (owner, kind, item) DO NOTHING");
    for (const { kind, item, text } of all) insert.run(owner, kind, item, changed, text.length, text);
    withinLimits(db, owner, new Set(all.map((a) => a.kind)));
  });
}

export function deleteItems(db: DatabaseSync, owner: number) {
  db.prepare("DELETE FROM own WHERE owner = ?").run(owner);
  db.prepare("DELETE FROM own_forgotten WHERE owner = ?").run(owner);
}
