// The personal tables by themselves: saved to a file, put back, and the lists of a home app given to
// an account online. Sessions are in no copy.
import { rmSync, writeFileSync } from "node:fs";
import type { DatabaseSync } from "node:sqlite";
import { initSessions } from "./sessions.ts";
import { createList, readLists, setMember } from "./watchlists.ts";

/** In the order in which they can be filled. */
const TABLES = {
  people: "id, google, name",
  own: "owner, kind, item, changed, size, value",
  watchlists: "id, owner, name, name_key",
  watchlist_members: "id, list_id, symbol",
};
/** Those whose numbers are never given twice. */
const COUNTED = "'people', 'watchlists'";
const FORMAT = 1;

/**
 * All of `work` or nothing, with files attached under their names, and nobody else writing meanwhile: a
 * running app waits. SQLite doesn't attach within a transaction.
 */
function alone<T>(db: DatabaseSync, files: Record<string, string>, work: () => T): T {
  const names = Object.keys(files);
  for (const name of names) db.prepare(`ATTACH ? AS ${name}`).run(files[name]!);
  try {
    db.exec("BEGIN IMMEDIATE");
    try {
      const result = work();
      db.exec("COMMIT");
      return result;
    } catch (error) {
      db.exec("ROLLBACK");
      throw error;
    }
  } finally {
    for (const name of names) db.exec(`DETACH ${name}`);
  }
}

function checkFormat(db: DatabaseSync) {
  if (Number(db.prepare("PRAGMA copy.user_version").get()!.user_version) !== FORMAT) throw new Error("This isn't a file that `save` made");
}

function counts(db: DatabaseSync) {
  const count = (table: string) => Number(db.prepare(`SELECT count(*) AS n FROM main.${table}`).get()!.n);
  return { people: count("people"), lists: count("watchlists"), items: count("own") };
}

/** A new file that only its owner may read; one that is there already is left alone. */
const newFile = (file: string) => { writeFileSync(file, "", { flag: "wx", mode: 0o600 }); };

function copyInto(db: DatabaseSync, to: string) {
  for (const [table, columns] of Object.entries(TABLES)) db.exec(`CREATE TABLE ${to}.${table} AS SELECT ${columns} FROM main.${table}`);
  db.exec(`CREATE TABLE ${to}.counted AS SELECT name, seq FROM main.sqlite_sequence WHERE name IN (${COUNTED}); PRAGMA ${to}.user_version = ${FORMAT}`);
}

export function saveOwn(db: DatabaseSync, file: string) {
  initSessions(db);
  newFile(file);
  return alone(db, { copy: file }, () => {
    copyInto(db, "copy");
    return counts(db);
  });
}

function putBack(db: DatabaseSync, now: number) {
  const latest = Number(db.prepare("SELECT max(changed) AS at FROM main.own").get()!.at ?? 0);
  db.exec("DELETE FROM main.sessions; DELETE FROM main.own_forgotten");
  for (const table of Object.keys(TABLES).reverse()) db.exec(`DELETE FROM main.${table}`);
  for (const [table, columns] of Object.entries(TABLES)) db.exec(`INSERT INTO main.${table} (${columns}) SELECT ${columns} FROM copy.${table}`);
  // Numbers given since the copy was made aren't given again.
  db.exec(`
    INSERT INTO main.sqlite_sequence (name, seq) SELECT name, 0 FROM copy.counted WHERE name NOT IN (SELECT name FROM main.sqlite_sequence);
    UPDATE main.sqlite_sequence AS s SET seq = max(seq, (SELECT c.seq FROM copy.counted c WHERE c.name = s.name)) WHERE name IN (SELECT name FROM copy.counted);
  `);
  // What a browser was told before now may not be true any more, so each asks for everything.
  db.prepare("INSERT INTO main.own_forgotten SELECT id, max(?, ?, (SELECT coalesce(max(changed), 0) FROM copy.own)) + 1 FROM main.people").run(now, latest);
}

/** Puts a copy in place of everything there is now, which goes to the new file `before`, and ends all sessions. */
export function restoreOwn(db: DatabaseSync, file: string, before: string, now = Date.now()) {
  initSessions(db);
  newFile(before);
  try {
    return alone(db, { copy: file, before }, () => {
      checkFormat(db);
      copyInto(db, "before");
      putBack(db, now);
      return counts(db);
    });
  } catch (error) {
    rmSync(before);
    throw error;
  }
}

/** Gives the lists of a home app's copy to the one account here. To lists of the same name the stocks are added. */
export function adoptLists(db: DatabaseSync, file: string) {
  initSessions(db);
  return alone(db, { copy: file }, () => {
    checkFormat(db);
    const people = db.prepare("SELECT id FROM main.people").all();
    if (people.length !== 1) throw new Error(`The lists go to the only account, and there are ${people.length}`);
    const owner = Number(people[0]!.id);
    const lists = db.prepare("SELECT id, name FROM copy.watchlists WHERE owner = 0 ORDER BY id").all();
    for (const { id, name } of lists) {
      const mine = readLists(db, owner).find((l) => l.name.toLowerCase() === String(name).toLowerCase())?.id ?? createList(db, owner, String(name));
      for (const { symbol } of db.prepare("SELECT symbol FROM copy.watchlist_members WHERE list_id = ? ORDER BY id").all(id!)) setMember(db, owner, mine, String(symbol), true);
    }
    return { lists: lists.length };
  });
}
