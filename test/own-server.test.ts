import assert from "node:assert/strict";
import { existsSync, mkdtempSync, readFileSync, rmSync, statSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import test, { type TestContext } from "node:test";
import { adoptLists, restoreOwn, saveOwn } from "../src/server/own-copy.ts";
import { change, changes, drop, initOwn, keep, LIMITS, take } from "../src/server/own.ts";
import { beginSession, forget, initSessions, personOf } from "../src/server/sessions.ts";
import { createList, initLists, readLists, setMember } from "../src/server/watchlists.ts";

function open(t: TestContext) {
  const db = new DatabaseSync(":memory:");
  t.after(() => db.close());
  db.exec("CREATE TABLE watch (symbol TEXT PRIMARY KEY, position INTEGER NOT NULL); PRAGMA user_version = 1");
  initLists(db);
  initOwn(db);
  initSessions(db);
  return db;
}
const note = (item: string, value: unknown = item) => ({ kind: "note", item, value });
const names = (found: { items: { item: string }[] }) => found.items.map((i) => i.item);
const DAY = 86_400_000;

test("a browser gets what changed since it last asked, deletions too", (t) => {
  const db = open(t);
  keep(db, 1, note("AAPL"), 1000);
  const first = changes(db, 1);
  assert.deepEqual(first, { now: 1000, whole: true, items: [{ kind: "note", item: "AAPL", value: "AAPL", changed: 1000 }] });
  // The clock standing still, or going back, hides nothing.
  keep(db, 1, note("MSFT"), 1000);
  drop(db, 1, "note", "AAPL", 900);
  const next = changes(db, 1, first.now);
  assert.deepEqual([next.whole, next.now, next.items.map((i) => [i.item, i.value])], [false, 1002, [["MSFT", "MSFT"], ["AAPL", null]]]);
  assert.deepEqual(names(changes(db, 1)), ["MSFT"]);
  assert.deepEqual(changes(db, 1, next.now).items, []);
  // A time that was never given out is from before a copy was put back.
  assert.equal(changes(db, 1, 5000).whole, true);
});

test("nobody sees, changes or deletes another's things", (t) => {
  const db = open(t);
  keep(db, 1, note("AAPL", "mine"), 1000);
  keep(db, 2, note("AAPL", "theirs"), 2000);
  drop(db, 2, "note", "AAPL", 3000);
  drop(db, 2, "note", "MSFT", 3000);
  assert.deepEqual(changes(db, 1).items.map((i) => i.value), ["mine"]);
  assert.deepEqual([changes(db, 1).now, changes(db, 2).items, changes(db, 3).items], [1000, [], []]);
});

test("what is sent has to have a known kind, a name, a value, and a size within the limits", (t) => {
  const db = open(t);
  for (const [given, status] of [
    [{ ...note("A"), kind: "watch" }, 404], [{ ...note("A"), kind: null }, 404], [note(""), 400], [{ ...note("A"), item: 5 }, 400],
    [note("A".repeat(LIMITS.name + 1), 1), 400], [note("A", null), 400], [{ ...note("A"), value: undefined }, 400], [note("A", "x".repeat(LIMITS.value)), 413],
  ] as const) assert.throws(() => keep(db, 1, given), { status }, JSON.stringify(given).slice(0, 80));
  assert.deepEqual(changes(db, 1).items, []);
});

test("there is a limit to the items of a kind, and to everything of a person; what is over it changes nothing", (t) => {
  const db = open(t);
  take(db, 1, Array.from({ length: LIMITS.items }, (_, i) => note(`N${i}`, 1)), 1000);
  assert.throws(() => keep(db, 1, note("MORE"), 2000), { status: 413 });
  keep(db, 1, note("N1", 2), 2000);
  drop(db, 1, "note", "N2", 2000);
  keep(db, 1, note("MORE"), 3000);
  keep(db, 1, { ...note("A"), kind: "flag" }, 3000);

  const long = "x".repeat(LIMITS.value - 2), room = Math.floor(LIMITS.all / LIMITS.value);
  for (let i = 0; i < room; i++) keep(db, 2, note(`L${i}`, long), 1000);
  assert.throws(() => keep(db, 2, note("MORE", long), 2000), { status: 413 });
  assert.equal(changes(db, 2).items.length, room);
});

test("taking along keeps what is there, and doesn't bring back what was deleted", (t) => {
  const db = open(t);
  keep(db, 1, note("AAPL", "newer"), 1000);
  keep(db, 1, note("MSFT"), 1000);
  drop(db, 1, "note", "MSFT", 1500);
  take(db, 1, [note("AAPL", "old"), note("MSFT"), note("NVDA")], 2000);
  assert.deepEqual(changes(db, 1).items.map((i) => i.value).sort(), ["NVDA", "newer"]);
  assert.throws(() => take(db, 1, [note("LLY"), note("")], 3000), { status: 400 });
  assert.deepEqual(names(changes(db, 1)).sort(), ["AAPL", "NVDA"]);
});

test("many changes at once: those there's room for are kept, after what is deleted has made some; a mistake changes nothing", (t) => {
  const db = open(t);
  take(db, 1, Array.from({ length: LIMITS.items }, (_, i) => note(`N${i}`, 1)), 1000);
  const { left } = change(db, 1, [note("A"), note("B"), { ...note("N0"), value: null }, note("N1", 2)], 2000);
  assert.deepEqual(left.map((l) => l.item), ["B"]);
  assert.match(left[0]!.error, /No more than/);
  assert.deepEqual(names(changes(db, 1, 1000)).sort(), ["A", "N0", "N1"]);
  assert.throws(() => change(db, 1, [note("N2", 5), note("")], 3000), { status: 400 });
  assert.deepEqual(names(changes(db, 1, 2002)), []);
});

test("marks go after a year or beyond their number, and a browser from before then is told everything", (t) => {
  const db = open(t);
  keep(db, 1, note("AAPL"), DAY);
  keep(db, 1, note("MSFT"), DAY);
  const { now: old } = changes(db, 1);
  drop(db, 1, "note", "MSFT", 2 * DAY);
  const { now: told } = changes(db, 1);
  keep(db, 1, note("LLY"), 400 * DAY);
  drop(db, 1, "note", "LLY", 400 * DAY);
  assert.deepEqual([changes(db, 1, old).whole, names(changes(db, 1, old))], [true, ["AAPL"]]);
  assert.deepEqual([changes(db, 1, told).whole, names(changes(db, 1, told))], [false, ["LLY"]]);

  const insert = db.prepare("INSERT INTO own VALUES (2, 'note', ?, ?, 0, NULL)");
  for (let i = 1; i <= LIMITS.marks; i++) insert.run(`N${i}`, i);
  keep(db, 2, note("A"), 9000);
  drop(db, 2, "note", "A", 9001);
  assert.equal(db.prepare("SELECT count(*) AS n FROM own WHERE owner = 2").get()!.n, LIMITS.marks);
  assert.deepEqual([changes(db, 2, 0).whole, changes(db, 2, 1).whole], [true, false]);
});

const ann = { google: "g-ann", name: "Ann" }, ben = { google: "g-ben", name: "Ben" };
const idOf = (db: DatabaseSync, token: string) => personOf(db, token, "rule")!.id;

test("someone new begins with one list; a deleted account leaves nothing, and its number isn't used again", (t) => {
  const db = open(t);
  const token = beginSession(db, ann, "rule"), id = idOf(db, token), other = idOf(db, beginSession(db, ben, "rule"));
  assert.deepEqual(readLists(db, id).map((l) => [l.name, l.symbols.length]), [["Watchlist", 12]]);
  beginSession(db, { ...ann, name: "Ann B" }, "rule");
  assert.deepEqual([readLists(db, id).length, personOf(db, token, "rule")], [1, { id, name: "Ann B" }]);

  for (const owner of [id, other]) {
    keep(db, owner, note("AAPL"));
    keep(db, owner, note("MSFT"));
    drop(db, owner, "note", "MSFT");
    db.prepare("INSERT INTO own_forgotten VALUES (?, 1)").run(owner);
  }
  forget(db, id);
  assert.equal(personOf(db, token, "rule"), null);
  // Every table there is, so that one added later isn't missed.
  const rows = (owner: number) => db.prepare("SELECT m.name AS tab, c.name AS col FROM sqlite_master m, pragma_table_info(m.name) c WHERE m.type = 'table' AND c.name IN ('owner', 'person')").all()
    .map(({ tab, col }) => [String(tab), Number(db.prepare(`SELECT count(*) AS n FROM ${tab} WHERE ${col} = ?`).get(owner)!.n)] as const);
  assert.deepEqual(rows(id).map(([tab, n]) => [tab, n]).sort(), [["own", 0], ["own_forgotten", 0], ["sessions", 0], ["watchlists", 0]]);
  assert.ok(rows(other).every(([, n]) => n > 0));
  assert.equal(db.prepare("SELECT count(*) AS n FROM watchlist_members").get()!.n, 12);
  assert.ok(idOf(db, beginSession(db, ann, "rule")) > other);
});

function folder(t: TestContext) {
  const at = mkdtempSync(join(tmpdir(), "own-"));
  t.after(() => rmSync(at, { recursive: true }));
  return at;
}

test("what is deleted or replaced isn't left in the database's file", (t) => {
  const file = join(folder(t), "app.sqlite"), db = new DatabaseSync(file);
  db.exec("CREATE TABLE watch (symbol TEXT PRIMARY KEY, position INTEGER NOT NULL); PRAGMA user_version = 1");
  initLists(db);
  initOwn(db);
  initSessions(db);
  const id = idOf(db, beginSession(db, ann, "rule")), long = (word: string) => `${word} `.repeat(2000);
  keep(db, id, note("A", long("REPLACED")));
  keep(db, id, note("A", "short"));
  keep(db, id, note("B", long("DROPPED")));
  drop(db, id, "note", "B");
  keep(db, id, note("C", long("FORGOTTEN")));
  const there = () => ["REPLACED", "DROPPED", "FORGOTTEN", "g-ann"].filter((word) => readFileSync(file).includes(word));
  assert.deepEqual(there(), ["FORGOTTEN", "g-ann"]);
  forget(db, id);
  assert.deepEqual(there(), []);
  db.close();
});

test("a copy put back brings everything as it was, ends the sessions, and tells each browser afresh", (t) => {
  const db = open(t), file = join(folder(t), "copy.sqlite");
  const token = beginSession(db, ann, "rule"), id = idOf(db, token);
  keep(db, id, note("AAPL", "before"));
  const lists = readLists(db, id);
  assert.deepEqual(saveOwn(db, file), { people: 1, lists: 2, items: 1 });
  assert.equal(statSync(file).mode & 0o777, 0o600);
  assert.throws(() => saveOwn(db, file), /EEXIST/);

  keep(db, id, note("AAPL", "after"));
  const { now: told } = changes(db, id);
  setMember(db, id, lists[0]!.id, "NVDA", false);
  const later = idOf(db, beginSession(db, ben, "rule"));
  const undo = `${file}.before`, now = readLists(db, id);
  assert.deepEqual(restoreOwn(db, file, undo), { people: 1, lists: 2, items: 1 });
  assert.equal(personOf(db, token, "rule"), null);
  assert.deepEqual(readLists(db, id), lists);
  assert.deepEqual([changes(db, id, told).whole, changes(db, id, told).items.map((i) => i.value)], [true, ["before"]]);
  // A change after that doesn't make the browser's old time good again.
  keep(db, id, note("MSFT"));
  assert.equal(changes(db, id, told).whole, true);
  assert.equal(changes(db, id, changes(db, id).now).whole, false);
  assert.ok(idOf(db, beginSession(db, ben, "rule")) > later);

  // What it replaced can be put back in turn, with whoever came after the copy.
  restoreOwn(db, undo, `${undo}.before`);
  assert.deepEqual([readLists(db, id), changes(db, id).items.map((i) => i.value), readLists(db, later).length], [now, ["after"], 1]);

  // On a new server.
  const fresh = open(t);
  restoreOwn(fresh, file, `${file}.empty`);
  assert.deepEqual(readLists(fresh, id), lists);
  assert.equal(idOf(fresh, beginSession(fresh, ann, "rule")), id);
});

test("only a file that `save` made is taken, and another changes nothing", (t) => {
  const db = open(t), file = join(folder(t), "other.sqlite"), other = new DatabaseSync(file);
  other.exec("CREATE TABLE x (y)");
  other.close();
  const token = beginSession(db, ann, "rule");
  assert.throws(() => restoreOwn(db, file, `${file}.before`), /isn't a file/);
  assert.throws(() => adoptLists(db, file), /isn't a file/);
  assert.equal(personOf(db, token, "rule")!.name, "Ann");
  assert.equal(existsSync(`${file}.before`), false);
});

test("the lists from home go to the only account, and to none if there are several", (t) => {
  const home = open(t), db = open(t), file = join(folder(t), "home.sqlite");
  setMember(home, 0, readLists(home, 0)[0]!.id, "XYZ", true);
  setMember(home, 0, createList(home, 0, "Focus"), "ABC", true);
  saveOwn(home, file);
  assert.throws(() => adoptLists(db, file), /there are 0/);
  const id = idOf(db, beginSession(db, ann, "rule"));
  const all = [["Watchlist", 13], ["Focus", 1]];
  for (let twice = 0; twice < 2; twice++) {
    assert.deepEqual(adoptLists(db, file), { lists: 2 });
    assert.deepEqual(readLists(db, id).map((l) => [l.name, l.symbols.length]), all);
  }
  beginSession(db, ben, "rule");
  assert.throws(() => adoptLists(db, file), /there are 2/);
});
