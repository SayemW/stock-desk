import assert from "node:assert/strict";
import test from "node:test";
import { testD1, wholeTables } from "./d1.ts";
import { alertChecks, markMet, saveChecked, waitingAlerts } from "../src/functions/alert-store.ts";
import type { Database } from "../src/functions/d1.ts";
import { changeLists, readLists, starterList, STARTER } from "../src/functions/lists.ts";
import { AT_ONCE, change, THERE } from "../src/functions/own-many.ts";
import { sessionsIn } from "../src/functions/sessions.ts";
import { changes, drop, forgetOwn, keep, LIMITS, startOwn, take } from "../src/functions/own.ts";

const asked: string[] = [];
async function withPeople(...people: string[]) {
  const { d1, sqlite } = testD1({ asked }), db = { ...d1, sqlite };
  for (const person of people) {
    await db.batch(startOwn(db, person, [starterList], 1));
  }
  return db;
}
const note = (item: string, value: unknown = "a note") => ({ kind: "note", item, value });
const alert = (item: string) => ({ kind: "alert", item, value: { symbol: item, kind: "sma50", above: true, target: null } });
const status = (code: number) => (error: { status?: number }) => error.status === code;

/** The sums kept beside the things against the things themselves. */
function sumsHold(db: Awaited<ReturnType<typeof withPeople>>, person: string) {
  const sums = db.sqlite.prepare("SELECT size, counts, marks FROM own_people WHERE person = ?").get(person)!;
  const there = db.sqlite.prepare("SELECT coalesce(sum(size), 0) AS size, count(*) - count(value) AS marks FROM own WHERE person = ?").get(person)!;
  assert.deepEqual([sums.size, sums.marks], [there.size, there.marks]);
  const counts = Object.entries(JSON.parse(String(sums.counts)) as Record<string, number>).filter(([, n]) => n).sort();
  const real = db.sqlite.prepare("SELECT kind, count(value) AS n FROM own WHERE person = ? GROUP BY kind HAVING n > 0 ORDER BY kind").all(person);
  assert.deepEqual(counts, real.map((r) => [r.kind, r.n]));
}

const flag = (item: string, value: number | null = 1) => ({ kind: "flag", item, value });

test("many changes at once: kept, replaced and deleted, with sums that hold, in one write of the sums", async () => {
  const db = await withPeople("1", "2");
  await keep(db, "1", flag("A"), { now: 10 });
  await drop(db, "1", "flag", "A", 11);
  await keep(db, "1", flag("B"), { now: 12 });
  await keep(db, "2", flag("B"), { now: 12 });
  asked.length = 0;
  assert.deepEqual(await change(db, "1", [flag("A", 5), flag("B", null), flag("C", 1), flag("C", 3), flag("GONE", null)], 20), { left: [] });
  assert.equal(asked.length, 4);
  sumsHold(db, "1");
  assert.deepEqual((await changes(db, "1", 12)).items.map(({ item, value, changed }) => [item, value, changed]).sort(), [["A", 5, 20], ["B", null, 20], ["C", 3, 20]]);
  assert.equal((await changes(db, "2")).items.length, 2, "nobody else's things change");
  await assert.rejects(change(db, "3", [flag("A")]), status(401));
  for (const wrong of [alert("A"), { kind: "list", item: "1", value: null }, { kind: "flag", item: "", value: 1 }]) await assert.rejects(change(db, "1", [flag("X"), wrong]), status(400));
  sumsHold(db, "1");
});

test("of many, those there's room for are kept, after what is deleted has made some", async () => {
  const db = await withPeople("1"), all = Array.from({ length: LIMITS.items }, (_, i) => flag(`S${i}`));
  assert.deepEqual((await change(db, "1", all)).left, []);
  const { left } = await change(db, "1", [flag("NEW"), flag("MORE"), flag("S0", null), flag("S1", 4)]);
  assert.deepEqual(left.map((l) => l.item), ["MORE"]);
  assert.match(left[0]!.error, /No more than 500/);
  sumsHold(db, "1");
  assert.deepEqual((await change(db, "1", [...all.map(({ item }) => flag(item, null)), flag("NEW", null)])).left, []);
  await change(db, "1", all);
  await change(db, "1", all.map(({ item }) => flag(item, null)));
  sumsHold(db, "1");
  const big = "x".repeat(60_000);
  assert.deepEqual((await change(db, "1", Array.from({ length: 10 }, (_, i) => note(`N${i}`, big)))).left.map((l) => l.item), ["N8", "N9"]);
  sumsHold(db, "1");
});

test("of many, what is the same already isn't written again, and too many at once are refused", async () => {
  const db = await withPeople("1"), all = [flag("A", 1), flag("B", 2), note("C", 'a "quoted" word, ü')];
  await change(db, "1", all, 10);
  asked.length = 0;
  assert.deepEqual(await change(db, "1", all, 20), { left: [] });
  assert.equal(asked.length, 2, "only looked up");
  await change(db, "1", [flag("A", 1), flag("B", 3)], 30);
  assert.deepEqual((await changes(db, "1", 10)).items.map(({ item, value }) => [item, value]), [["B", 3]]);
  sumsHold(db, "1");
  await assert.rejects(change(db, "1", Array.from({ length: AT_ONCE + 1 }, (_, i) => flag(`S${i}`, null))), status(400));
});

test("what is there of many is looked up one by one, not in all of a person's things", async () => {
  const { sqlite } = await withPeople("1"), plan = sqlite.prepare(`EXPLAIN QUERY PLAN ${THERE}`).all("1", "[]").map((r) => r.detail);
  assert.ok(plan.includes("SEARCH o USING PRIMARY KEY (person=? AND kind=? AND item=?)"), plan.join("; "));
});

test("many changes at the same moment as another are worked out again", async () => {
  const db = await withPeople("1");
  await Promise.all([change(db, "1", [flag("A"), flag("B")]), change(db, "1", [flag("B", 2), flag("C")]), keep(db, "1", flag("D"))]);
  sumsHold(db, "1");
  assert.deepEqual((await changes(db, "1")).items.filter((i) => i.kind === "flag").map((i) => i.item).sort(), ["A", "B", "C", "D"]);
});

test("what one keeps comes back, only what changed, and never to another person", async () => {
  const db = await withPeople("1", "2");
  await keep(db, "1", note("AAPL", "first"), { now: 10 });
  const { changed } = await keep(db, "1", note("MSFT", { text: "käse 🧀" }), { now: 5 });
  assert.equal(changed, 11, "later than the change before, whatever the clock says");
  assert.deepEqual((await changes(db, "1", 10)).items, [{ kind: "note", item: "MSFT", value: { text: "käse 🧀" }, changed: 11 }]);
  await keep(db, "1", note("AAPL", "second"));
  await drop(db, "1", "note", "MSFT");
  const { whole, items, now } = await changes(db, "1", 11);
  assert.deepEqual([whole, items.map((i) => [i.item, i.value])], [false, [["AAPL", "second"], ["MSFT", null]]]);
  assert.deepEqual(await changes(db, "1", now), { now, whole: false, items: [] });
  const all = await changes(db, "1");
  assert.deepEqual([all.whole, all.items.map((i) => i.item)], [true, ["1", "AAPL"]]);
  assert.equal((await changes(db, "1", now + 1e6)).items.length, 2, "a time never given out");
  assert.deepEqual((await changes(db, "2")).items.map((i) => i.kind), ["list"]);
  await drop(db, "2", "note", "AAPL");
  assert.equal((await changes(db, "1")).items.length, 2);
  sumsHold(db, "1");
  sumsHold(db, "2");
});

test("no more than the most is kept, and what's there can still be made shorter or deleted", async () => {
  const db = await withPeople("1");
  for (let i = 0; i < 100; i++) await keep(db, "1", alert(`A${i}`));
  await assert.rejects(keep(db, "1", alert("B")), /No more than 100/);
  await keep(db, "1", alert("A5"));
  await drop(db, "1", "alert", "A5");
  await keep(db, "1", alert("B"));
  const long = "x".repeat(LIMITS.value - 2);
  for (let i = 0; i < 7; i++) await keep(db, "1", note(`N${i}`, long));
  await assert.rejects(keep(db, "1", note("N7", long)), /no more room/);
  await keep(db, "1", note("N1", long));
  await keep(db, "1", note("N1", "short"));
  await assert.rejects(keep(db, "1", note("N9", `${long}x`)), status(413));
  for (const wrong of [note(""), note("x".repeat(201)), note("A", null), { ...note("A"), kind: "other" }, { kind: "list", item: "x", value: STARTER }, { kind: "list", item: "7", value: "x" }]) {
    await assert.rejects(keep(db, "1", wrong));
  }
  sumsHold(db, "1");
});

test("taking along keeps what fits, says what doesn't, and brings nothing deleted back", async () => {
  const db = await withPeople("1");
  await keep(db, "1", note("AAPL", "theirs"));
  await keep(db, "1", note("GONE"));
  await drop(db, "1", "note", "GONE");
  const alerts = Array.from({ length: 102 }, (_, i) => alert(`A${i}`));
  const { left } = await take(db, "1", [note("AAPL", "mine"), note("GONE"), note("NEW", "🧀"), note("NEW", "twice"), ...alerts]);
  assert.deepEqual(left, [{ kind: "alert", item: "A100", why: "many" }, { kind: "alert", item: "A101", why: "many" }]);
  const { items } = await changes(db, "1");
  assert.deepEqual(items.filter((i) => i.kind === "note").map((i) => i.value).sort(), ["theirs", "🧀"]);
  const long = Array.from({ length: 9 }, (_, i) => note(`N${i}`, "x".repeat(60_000)));
  assert.deepEqual((await take(db, "1", [...long, note("SMALL")])).left, [{ kind: "note", item: "N8", why: "full" }]);
  sumsHold(db, "1");
});

test("a change that comes between is seen, and what fits worked out again", async () => {
  const db = await withPeople("1");
  let between = true;
  const racing: Database = {
    prepare: (sql) => db.prepare(sql),
    async batch<T>(all: Parameters<Database["batch"]>[0]) {
      const answer = await db.batch<T>(all);
      if (between) { between = false; await keep(db, "1", note("A", "first")); }
      return answer;
    },
  };
  await take(racing, "1", [note("A", "second"), note("B")]);
  assert.deepEqual((await changes(db, "1")).items.filter((i) => i.kind === "note").map((i) => i.value), ["first", "a note"]);
  between = true;
  await assert.rejects(async () => {
    const { changed } = await keep(db, "1", note("C"));
    await keep(db, "1", note("C", "elsewhere"));
    await keep(db, "1", note("C", "late"), { seen: changed });
  }, status(409));
  sumsHold(db, "1");
});

test("old marks go, and a browser from before then is told everything", async () => {
  const db = await withPeople("1");
  const { changed: early } = await keep(db, "1", note("STAYS"));
  for (let i = 0; i <= LIMITS.marks; i++) {
    await keep(db, "1", note(`N${i}`));
    await drop(db, "1", "note", `N${i}`);
  }
  sumsHold(db, "1");
  assert.equal(db.sqlite.prepare("SELECT count(*) AS n FROM own WHERE value IS NULL").get()!.n, LIMITS.marks / 2);
  const { whole, items } = await changes(db, "1", early);
  assert.deepEqual([whole, items.map((i) => i.item)], [true, ["1", "STAYS"]]);
});

test("a deleted account leaves nothing, and nothing can be kept for it afterwards", async () => {
  const db = await withPeople("1", "2");
  await keep(db, "1", alert("AAPL"));
  await keep(db, "2", alert("MSFT"));
  const { version } = await alertChecks(db);
  await sessionsIn(db, "", { forgetting: [forgetOwn] }).forget("1");

  assert.notEqual((await alertChecks(db)).version, version);
  const tables = db.sqlite.prepare("SELECT m.name FROM sqlite_master m JOIN pragma_table_info(m.name) c WHERE m.type = 'table' AND c.name = 'person'").all().map((r) => String(r.name));
  // Those of the limits, of the messages, the owner and the visits have tests of their own.
  const others = new Set(["days", "owner", "seen", "push_devices", "push_waiting"]), mine = tables.filter((t) => !others.has(t));
  assert.deepEqual(mine.sort(), ["own", "own_people", "sessions"]);
  for (const table of mine) assert.deepEqual(db.sqlite.prepare(`SELECT DISTINCT person FROM ${table}`).all().map((r) => r.person), table === "sessions" ? [] : ["2"]);
  for (const late of [() => keep(db, "1", note("A")), () => drop(db, "1", "note", "A"), () => take(db, "1", [note("A")]), () => changes(db, "1"), () => changeLists(db, "1", { make: "A" })]) {
    await assert.rejects(late, status(401));
  }
  assert.equal(db.sqlite.prepare("SELECT count(*) AS n FROM own WHERE person = '1'").get()!.n, 0);
});

test("lists: made, renamed, filled, and deleted but for the last", async () => {
  const db = await withPeople("1", "2");
  assert.deepEqual((await readLists(db, "1")).map((l) => [l.id, l.name, l.symbols.length]), [[1, "Watchlist", STARTER.symbols.length]]);
  await assert.rejects(changeLists(db, "1", { id: 1, remove: true }), status(409));
  const [, made] = await changeLists(db, "1", { make: " Growth " }, 50);
  assert.deepEqual(made, { id: 50, name: "Growth", symbols: [] });
  await assert.rejects(changeLists(db, "1", { make: "growth" }), status(409));
  await assert.rejects(changeLists(db, "1", { make: " " }), status(400));
  // Two browsers at the same moment: both stocks are there.
  await Promise.all(["AMD", "NVDA"].map((symbol) => changeLists(db, "1", { id: 50, symbols: [symbol], included: true })));
  const renamed = await changeLists(db, "1", { id: 50, rename: "GROWTH" });
  assert.deepEqual([renamed[1]!.name, renamed[1]!.symbols.sort()], ["GROWTH", ["AMD", "NVDA"]]);
  assert.deepEqual((await changeLists(db, "1", { id: 50, symbols: ["AMD"], included: false }))[1]!.symbols, ["NVDA"]);
  await assert.rejects(changeLists(db, "2", { id: 50, remove: true }), status(404));
  assert.equal((await changeLists(db, "1", { id: 50, remove: true })).length, 1);
  assert.equal((await changeLists(db, "1", { make: "Again" }, 50))[1]!.id, 51, "never a number that one had before");
  const names = Array.from({ length: 48 }, (_, i) => `L${i}`);
  for (const make of names) await changeLists(db, "1", { make }, 50);
  await assert.rejects(changeLists(db, "1", { make: "One more" }), status(413));
  sumsHold(db, "1");
});

test("alerts: those waiting are read once, and each is met once", async () => {
  const db = await withPeople("1", "2");
  await keep(db, "1", alert("AAPL"));
  await keep(db, "2", alert("AAPL"));
  await keep(db, "2", note("AAPL"));
  // What no page of ours sends.
  const wrong = [1, "text", [], { symbol: "aapl; x" }, { symbol: "AAPL", kind: "price", above: true, target: "9" }, { symbol: "AAPL", kind: "other", above: true }, { symbol: "AAPL", kind: "pivot", above: true, target: null }];
  for (const [i, value] of wrong.entries()) await keep(db, "2", { kind: "alert", item: `wrong ${i}`, value });
  const { version } = await alertChecks(db), [mine, other] = await waitingAlerts(db);
  await saveChecked(db, 1000);
  await saveChecked(db, 900);
  assert.deepEqual(await alertChecks(db), { version, checked: 1000 });
  assert.equal(await markMet(db, mine!, { at: 990, price: 200.5, level: 200 }), true);
  assert.equal(await markMet(db, mine!, { at: 995, price: 201, level: 200 }), false, "met already");
  await keep(db, "2", alert("AAPL"));
  assert.equal(await markMet(db, other!, { at: 990, price: 200.5, level: 200 }), false, "set anew since");
  assert.deepEqual((await waitingAlerts(db)).map((a) => a.person), ["2"]);
  assert.ok((await alertChecks(db)).version > version);
  const [met] = (await changes(db, "1", mine!.changed)).items;
  assert.deepEqual(met!.value, { symbol: "AAPL", kind: "sma50", above: true, target: null, met: { at: 990, price: 200.5, level: 200 } });
  await db.batch(forgetOwn(db, "2"));
  assert.equal(await markMet(db, other!, { at: 990, price: 1, level: 1 }), false, "account deleted");
});

test("an alert goes to the check as a price or an average, from when it was set", async () => {
  const db = await withPeople("1");
  const set = (item: string, more: object) => keep(db, "1", { kind: "alert", item, value: { symbol: "BRK.B", above: true, target: 500, ...more } }, { now: 1000 });
  await set("a", { kind: "pivot", since: 900 });
  await set("b", { kind: "price", since: 5000 });
  await set("c", { kind: "sma200", target: null });
  const found = (await waitingAlerts(db)).sort((a, b) => a.item.localeCompare(b.item));
  assert.deepEqual(found.map((a) => [a.kind, a.target, a.since]), [["price", 500, 900], ["price", 500, 1001], ["sma200", null, 1002]]);
});

test("one person's alert can't stop everybody's check, by its length or its depth", async () => {
  const db = await withPeople("1", "2");
  await keep(db, "2", alert("AAPL"));
  const deep = `${"[".repeat(1100)}${"]".repeat(1100)}`;
  for (const extra of [JSON.parse(deep) as unknown, "x".repeat(500)]) {
    const given = { ...alert("MSFT"), value: { ...alert("MSFT").value, extra } };
    await assert.rejects(keep(db, "1", given), status(413));
    await assert.rejects(take(db, "1", [given]), status(413));
  }
  // The longest there may be can still be met.
  const long = { ...alert("MSFT").value, extra: "" };
  long.extra = "x".repeat(LIMITS.alert - JSON.stringify(long).length);
  await keep(db, "1", { kind: "alert", item: "MSFT", value: long });
  for (const one of await waitingAlerts(db)) assert.equal(await markMet(db, one, { at: 1, price: 2, level: 2 }), true);
  assert.deepEqual(await waitingAlerts(db), []);
  sumsHold(db, "1");
});

test("no statement goes through a whole table", () => {
  const { sqlite } = testD1(), statements = new Set(asked);
  assert.ok(statements.size > 15);
  for (const sql of statements) {
    assert.deepEqual(wholeTables(sqlite, sql), [], sql);
  }
});
