import test, { type TestContext } from "node:test";
import assert from "node:assert/strict";
import { DatabaseSync } from "node:sqlite";
import { initLists, readLists, createList, renameList, deleteList, setMember } from "../src/server/watchlists.ts";

function legacy(t: TestContext) {
  const db = new DatabaseSync(":memory:");
  t.after(() => db.close());
  db.exec("CREATE TABLE watch (symbol TEXT PRIMARY KEY, position INTEGER NOT NULL); PRAGMA user_version = 1");
  return db;
}

function setup(t: TestContext) {
  const db = legacy(t);
  initLists(db);
  assert.deepEqual(readLists(db)[0].symbols, []);
  deleteList(db, readLists(db)[0].id);
  return db;
}

test("preserves order and empty lists across repeated initialization", (t) => {
  const db = setup(t);
  const a = createList(db, " A ");
  const b = createList(db, "B");
  for (const s of ["brk.b", "XYZ", " BRK.B "]) setMember(db, a, s, true);
  setMember(db, b, "XYZ", true);
  setMember(db, b, "xyz", false);
  renameList(db, a, "Focus");
  initLists(db);
  assert.deepEqual(readLists(db), [
    { id: a, name: "Focus", symbols: ["BRK.B", "XYZ"] },
    { id: b, name: "B", symbols: [] },
  ]);
});

test("rejects blank and conflicting names while allowing case changes", (t) => {
  const db = setup(t);
  const a = createList(db, "A");
  const b = createList(db, "B");
  assert.throws(() => createList(db, " a "));
  assert.throws(() => renameList(db, b, "a"));
  assert.throws(() => renameList(db, b, " "));
  renameList(db, a, "a");
  assert.deepEqual(
    readLists(db).map((l) => l.name),
    ["a", "B"],
  );
});

test("deletion removes members and stale edits cannot affect a replacement", (t) => {
  const db = setup(t);
  const id = createList(db, "A");
  setMember(db, id, "XYZ", true);
  deleteList(db, id);
  assert.equal(db.prepare("SELECT count(*) AS n FROM watchlist_members").get()!.n, 0);
  const replacement = createList(db, "A");
  assert.notEqual(id, replacement);
  assert.throws(() => setMember(db, id, "XYZ", true));
  assert.equal(renameList(db, id, "Other"), 0);
});

test("imports v1 symbols once in position order and respects subsequent edits", (t) => {
  const db = legacy(t);
  db.exec("INSERT INTO watch VALUES ('XYZ', 7), ('BRK.B', 2), ('ABC', 4)");
  initLists(db);
  assert.equal(db.prepare("PRAGMA user_version").get()!.user_version, 2);
  const [list] = readLists(db);
  assert.deepEqual(list.symbols, ["BRK.B", "ABC", "XYZ"]);
  setMember(db, list.id, "ABC", false);
  initLists(db);
  assert.deepEqual(readLists(db), [{ ...list, symbols: ["BRK.B", "XYZ"] }]);
});

test("rolls back a failed import and allows retry", (t) => {
  const db = legacy(t);
  db.exec("INSERT INTO watch VALUES ('ABC', 1), (NULL, 2)");
  assert.throws(() => initLists(db), /NOT NULL/);
  assert.equal(db.prepare("PRAGMA user_version").get()!.user_version, 1);
  assert.equal(db.prepare("SELECT count(*) AS n FROM watch").get()!.n, 2);
  db.exec("DELETE FROM watch WHERE symbol IS NULL");
  initLists(db);
  assert.deepEqual(readLists(db)[0].symbols, ["ABC"]);
});
