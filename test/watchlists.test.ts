import test, { type TestContext } from "node:test";
import assert from "node:assert/strict";
import { DatabaseSync } from "node:sqlite";
import { initLists, readLists, createList, renameList, deleteList, deleteLists, putFirst, setMember, setMembers, MOST } from "../src/server/watchlists.ts";

function legacy(t: TestContext) {
  const db = new DatabaseSync(":memory:");
  t.after(() => db.close());
  db.exec("CREATE TABLE watch (symbol TEXT PRIMARY KEY, position INTEGER NOT NULL); PRAGMA user_version = 1");
  return db;
}

function setup(t: TestContext) {
  const db = legacy(t);
  initLists(db);
  assert.deepEqual(readLists(db, 0)[0].symbols, []);
  deleteList(db, 0, readLists(db, 0)[0].id);
  return db;
}

test("preserves order and empty lists across repeated initialization", (t) => {
  const db = setup(t);
  const a = createList(db, 0, " A ");
  const b = createList(db, 0, "B");
  for (const s of ["brk.b", "XYZ", " BRK.B "]) setMember(db, 0, a, s, true);
  setMember(db, 0, b, "XYZ", true);
  setMember(db, 0, b, "xyz", false);
  renameList(db, 0, a, "Focus");
  initLists(db);
  assert.deepEqual(readLists(db, 0), [
    { id: a, name: "Focus", symbols: ["BRK.B", "XYZ"] },
    { id: b, name: "B", symbols: [] },
  ]);
});

test("rejects blank and conflicting names while allowing case changes", (t) => {
  const db = setup(t);
  const a = createList(db, 0, "A");
  const b = createList(db, 0, "B");
  assert.throws(() => createList(db, 0, " a "));
  assert.throws(() => renameList(db, 0, b, "a"));
  assert.throws(() => renameList(db, 0, b, " "));
  renameList(db, 0, a, "a");
  assert.deepEqual(
    readLists(db, 0).map((l) => l.name),
    ["a", "B"],
  );
});

test("deletion removes members and stale edits cannot affect a replacement", (t) => {
  const db = setup(t);
  const id = createList(db, 0, "A");
  setMember(db, 0, id, "XYZ", true);
  deleteList(db, 0, id);
  assert.equal(db.prepare("SELECT count(*) AS n FROM watchlist_members").get()!.n, 0);
  const replacement = createList(db, 0, "A");
  assert.notEqual(id, replacement);
  assert.equal(setMember(db, 0, id, "XYZ", true), 0);
  assert.equal(renameList(db, 0, id, "Other"), 0);
});

test("imports v1 symbols once in position order and respects subsequent edits", (t) => {
  const db = legacy(t);
  db.exec("INSERT INTO watch VALUES ('XYZ', 7), ('BRK.B', 2), ('ABC', 4)");
  initLists(db);
  assert.equal(db.prepare("PRAGMA user_version").get()!.user_version, 3);
  const [list] = readLists(db, 0);
  assert.deepEqual(list.symbols, ["BRK.B", "ABC", "XYZ"]);
  setMember(db, 0, list.id, "ABC", false);
  initLists(db);
  assert.deepEqual(readLists(db, 0), [{ ...list, symbols: ["BRK.B", "XYZ"] }]);
});

test("rolls back a failed import and allows retry", (t) => {
  const db = legacy(t);
  db.exec("INSERT INTO watch VALUES ('ABC', 1), (NULL, 2)");
  assert.throws(() => initLists(db), /NOT NULL/);
  assert.equal(db.prepare("PRAGMA user_version").get()!.user_version, 1);
  assert.equal(db.prepare("SELECT count(*) AS n FROM watch").get()!.n, 2);
  db.exec("DELETE FROM watch WHERE symbol IS NULL");
  initLists(db);
  assert.deepEqual(readLists(db, 0)[0].symbols, ["ABC"]);
});

test("an older database keeps its lists, their numbers and stocks, and never gives a number again", (t) => {
  const db = new DatabaseSync(":memory:");
  t.after(() => db.close());
  db.exec(`
    CREATE TABLE watchlists (id INTEGER PRIMARY KEY AUTOINCREMENT, name TEXT NOT NULL, name_key TEXT UNIQUE NOT NULL);
    CREATE TABLE watchlist_members (id INTEGER PRIMARY KEY, list_id INTEGER NOT NULL REFERENCES watchlists(id) ON DELETE CASCADE,
      symbol TEXT NOT NULL, UNIQUE(list_id, symbol));
    INSERT INTO watchlists VALUES (3, 'Focus', 'focus'), (5, 'Empty', 'empty'), (9, 'Gone', 'gone');
    INSERT INTO watchlist_members VALUES (4, 3, 'XYZ'), (7, 3, 'ABC');
    DELETE FROM watchlists WHERE id = 9;
    PRAGMA user_version = 2;
  `);
  initLists(db);
  const kept = [{ id: 3, name: "Focus", symbols: ["XYZ", "ABC"] }, { id: 5, name: "Empty", symbols: [] }];
  assert.deepEqual(readLists(db, 0), kept);
  initLists(db);
  assert.deepEqual(readLists(db, 0), kept);
  assert.equal(createList(db, 0, "New"), 10);
  deleteList(db, 0, 3);
  assert.equal(db.prepare("SELECT count(*) AS n FROM watchlist_members").get()!.n, 0);
  assert.deepEqual(db.prepare("PRAGMA foreign_key_check").all(), []);
});

test("nobody reads or changes another's list, and both may use one name", (t) => {
  const db = setup(t);
  const [mine, theirs] = [createList(db, 1, "Focus"), createList(db, 2, "focus")];
  setMember(db, 1, mine, "ABC", true);
  assert.deepEqual([setMember(db, 2, mine, "XYZ", true), setMember(db, 2, mine, "ABC", false), renameList(db, 2, mine, "Taken"), deleteList(db, 2, mine)], [0, 0, 0, 0]);
  assert.deepEqual(readLists(db, 1), [{ id: mine, name: "Focus", symbols: ["ABC"] }]);
  assert.deepEqual(readLists(db, 2), [{ id: theirs, name: "focus", symbols: [] }]);
  deleteLists(db, 2);
  assert.deepEqual([readLists(db, 1).length, readLists(db, 2).length], [1, 0]);
});

test("lists, and stocks in one, have a limit for each person", (t) => {
  const db = setup(t);
  for (let i = 0; i < MOST.lists; i++) createList(db, 1, `List ${i}`);
  assert.throws(() => createList(db, 1, "One more"), /No more than 100/);
  const id = createList(db, 2, "Long");
  for (let i = 0; i < MOST.stocks; i++) setMember(db, 2, id, `S${i}`, true);
  assert.throws(() => setMember(db, 2, id, "MORE", true), /room for 1000/);
});

test("many stocks go into a list at once or none of them, and back to their old places", () => {
  const db = new DatabaseSync(":memory:");
  db.exec("PRAGMA foreign_keys = ON; CREATE TABLE watch (symbol TEXT PRIMARY KEY, position INTEGER NOT NULL); PRAGMA user_version = 1");
  initLists(db);
  const id = createList(db, 0, "Many"), now = () => readLists(db, 0).find((l) => l.id === id)!.symbols;
  setMembers(db, 0, id, ["A", "B", "C", "D"], true);
  setMembers(db, 0, id, ["A", "C"], false);
  setMembers(db, 0, id, ["E"], true);
  assert.deepEqual(now(), ["B", "D", "E"]);
  putFirst(db, 0, id, ["A", "B", "C", "D"]);
  assert.deepEqual(now(), ["A", "B", "C", "D", "E"]);
  assert.throws(() => setMembers(db, 0, id, Array.from({ length: MOST.stocks }, (_, i) => `S${i}`), true), /room for/);
  assert.equal(now().length, 5);
});
