// Lean evenings in a row, through the kept history as the host has it, against a Yahoo with made-up stocks. Something is
// broken on purpose each time: it has to come right by itself, and the log has to say so.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { DatabaseSync } from "node:sqlite";
import { afterEach, beforeEach, mock, test } from "node:test";
import { eveningSql, together, type Evening, type Kept, type Piece } from "../scripts/history-form.ts";
import { lacking, takeOut, withGiven, type GivenDay } from "../scripts/given-days.ts";
import { barsOf } from "../src/server/bulk.ts";
import { db } from "../src/server/db.ts";
import { takeEvening } from "../src/server/evening.ts";
import { allFound, takeFound, type Found } from "../src/server/found-splits.ts";
import { DAYS, eveningOf, madeUpYahoo } from "./made-up-yahoo.ts";

const COUNT = 60;
/** Each stock comes whole once in so many evenings. */
const ROUND = 20;
let yahoo: ReturnType<typeof madeUpYahoo>;
let store: DatabaseSync;
let log: string[];
/** Days that somebody gave from their own computer. */
let given: GivenDay[];

beforeEach(() => {
  yahoo = madeUpYahoo(COUNT);
  store = new DatabaseSync(":memory:");
  store.exec(readFileSync("migrations-history/0001_history.sql", "utf8"));
  log = [];
  given = [];
  mock.timers.enable({ apis: ["Date"], now: eveningOf(DAYS[0]!) });
  mock.method(globalThis, "fetch", yahoo.answer);
  // Nobody has to be spared here.
  mock.method(globalThis, "setTimeout", (then: () => void) => setImmediate(then));
  mock.method(console, "log", (line: string) => void log.push(line));
});
afterEach(() => {
  mock.timers.reset();
  mock.restoreAll();
});

const read = (): Kept | null =>
  together(store.prepare("SELECT made, day FROM evenings").all() as unknown as Kept[], store.prepare("SELECT * FROM pieces").all() as unknown as Piece[]);

/** Null also where it can't be used, and the log says why. */
function readable(): Kept | null {
  try {
    return read();
  } catch (error) {
    console.log(`The kept history can't be used: ${(error as Error).message}`);
    return null;
  }
}

/** One evening as history.ts and night.ts make it, on a machine that is empty before. Gives what is to be written. */
async function make(day: string, minute = 30): Promise<Evening> {
  yahoo.now = day;
  Object.assign(yahoo.asked, { month: 0, whole: [], other: 0 });
  log = [];
  mock.timers.setTime(eveningOf(day));
  db.exec("DELETE FROM prices; DELETE FROM found_splits; DELETE FROM open_jumps");
  const kept = readable();
  if (kept) takeFound(kept.beside.found as Partial<Found>);
  const stocks = new Map(kept?.stocks), more = lacking(stocks, given);
  for (const [symbol, days] of more) stocks.set(symbol, withGiven(stocks.get(symbol)!, days));
  const prices = await takeEvening(yahoo.names, day, stocks, kept?.day === day);
  for (const [symbol, days] of more) if (!prices.whole.has(symbol)) prices.changed.set(symbol, [...days, ...prices.changed.get(symbol) ?? []]);
  return { made: `${day}T22:${minute}`, day, ...prices, beside: { found: allFound() }, symbols: yahoo.names.filter((s) => prices.whole.has(s) || kept?.stocks.has(s)) };
}
async function evening(day: string, minute?: number) {
  const made = await make(day, minute);
  store.exec(eveningSql(made, readable()));
  return made;
}
/** Evenings in a row, up to the last of DAYS less `left`. */
async function evenings(count: number, left = 0) {
  for (const day of DAYS.slice(DAYS.length - left - count, DAYS.length - left)) await evening(day);
}
const day = (fromEnd: number) => DAYS.at(-1 - fromEnd)!;

const plain = (bars: readonly { time: string; open: number | null; high: number; low: number; close: number; volume: number }[]) => bars.map(({ time, high, low, close, volume }) => ({ time, high, low, close, volume }));
/** The stocks whose prices, in this evening's own store or in the history, aren't those that Yahoo has whole. */
function wrong(): string[] {
  const kept = read()!.stocks;
  return yahoo.names.filter((s) => {
    const right = JSON.stringify(plain(yahoo.whole(s).bars));
    return JSON.stringify(plain(barsOf(s))) !== right || JSON.stringify(plain(kept.get(s)!.bars)) !== right;
  });
}
const says = (what: RegExp) => assert.ok(log.some((line) => what.test(line)), `${what} isn't in the log:\n${log.join("\n")}`);

test("evening after evening it is what the long way gives, with few requests", async () => {
  await evening(day(25));
  assert.equal(yahoo.asked.whole.length, COUNT);
  for (let i = 24; i >= 0; i--) {
    await evening(day(i));
    assert.deepEqual(wrong(), [], day(i));
    assert.deepEqual([yahoo.asked.month, yahoo.asked.whole.length, yahoo.asked.other], [COUNT / 20, COUNT / ROUND, 0]);
  }
  // A stock's opens lack only since it came whole, and each did within the round.
  for (const { bars, whole } of read()!.stocks.values()) {
    assert.ok(whole >= day(ROUND));
    assert.ok(bars.every((b) => b.time > whole || b.open !== null));
  }
});

test("a day that Yahoo loses stays as it was kept, and when it's back nothing changes", async () => {
  await evenings(3, 3);
  yahoo.lost.add(day(3));
  for (const i of [2, 1]) {
    await evening(day(i));
    assert.deepEqual(wrong(), []);
    assert.equal(yahoo.asked.whole.length, COUNT / ROUND);
  }
  says(/kept as stored for 3 stocks/);
  yahoo.lost.clear();
  await evening(day(0));
  assert.deepEqual(wrong(), []);
});

test("a lost day stays for good, also once every stock has come whole again", async () => {
  await evenings(2, ROUND + 4);
  yahoo.lost.add(day(ROUND + 4));
  for (let i = ROUND + 3; i >= 0; i--) {
    await evening(day(i));
    assert.deepEqual(wrong(), [], day(i));
  }
});

test("a lost day that nobody had goes in once somebody gives it, over a split too, and stays", async () => {
  const gone = day(5), split = yahoo.names.at(-1)!;
  yahoo.lost.add(gone);
  await evenings(2, 3);
  assert.equal(wrong().length, COUNT);
  given = [takeOut(gone, yahoo.names.map((symbol) => ({ symbol, bars: yahoo.whole(symbol).bars, isOurs: false, isLate: true }))).given];
  const stock = yahoo.stocks.get(split)!;
  stock.splits.push({ date: day(2), ratio: 2, known: day(2) });
  stock.bars = stock.bars.map((b) => (b.time < day(2) ? b : { ...b, open: b.open / 2, high: b.high / 2, low: b.low / 2, close: b.close / 2, volume: 2 * b.volume }));
  for (const i of [2, 1, 0]) {
    await evening(day(i));
    assert.deepEqual(wrong(), [], day(i));
  }
});

test("a wrong old close comes right the same evening, and within the round where a month doesn't reach it", async () => {
  await evenings(2, 22);
  const kept = read()!, [near, far] = yahoo.names as [string, string];
  for (const [symbol, at] of [[near, -5], [far, -40]] as const) {
    const { bars, ...rest } = kept.stocks.get(symbol)!;
    kept.stocks.set(symbol, { ...rest, bars: bars.with(at, { ...bars.at(at)!, close: bars.at(at)!.close * 1.01 }) });
  }
  store.exec("DELETE FROM pieces; DELETE FROM evenings");
  store.exec(eveningSql({ ...kept, whole: kept.stocks, changed: new Map(), symbols: yahoo.names }, null));
  await evening(day(21));
  says(/1 with another close/);
  assert.deepEqual(wrong(), [far]);
  await evenings(ROUND, 1);
  assert.deepEqual(wrong(), []);
});

test("a split comes right, heard of at once or an evening late", async () => {
  const [once, late, reverse] = yahoo.names as [string, string, string];
  await evenings(2, 3);
  const split = (symbol: string, ratio: number, known: string) => {
    const stock = yahoo.stocks.get(symbol)!, price = (x: number) => x / ratio;
    stock.splits.push({ date: day(2), ratio, known });
    stock.bars = stock.bars.map((b) => (b.time < day(2) ? b : { ...b, open: price(b.open), high: price(b.high), low: price(b.low), close: price(b.close), volume: Math.round(b.volume * ratio) }));
  };
  split(once, 4, day(2));
  split(late, 3, day(1));
  split(reverse, 0.1, day(2));
  await evening(day(2));
  assert.deepEqual(wrong().filter((s) => s !== late), []);
  says(/far from the day before/);
  for (const i of [1, 0]) {
    await evening(day(i));
    assert.deepEqual(wrong(), []);
  }
  assert.deepEqual(read()!.stocks.get(late)!.splits, [{ date: day(2), ratio: 3 }]);
});

test("an evening left out, or stopped halfway, is made up for by the next", async () => {
  await evenings(3, 4);
  await evening(day(2));
  assert.deepEqual(wrong(), []);
  says(/60 days behind/);
  const text = eveningSql(await make(day(1)), read()), before = read()!.day;
  store.exec(text.slice(0, text.indexOf("INSERT INTO evenings")));
  assert.equal(read()!.day, before);
  await evening(day(0));
  assert.deepEqual(wrong(), []);
  says(/60 days behind/);
});

test("with the store gone or broken it goes the long way, and the evening after is lean again", async () => {
  for (const [at, broken] of ["DELETE FROM pieces; DELETE FROM evenings", "DELETE FROM pieces WHERE name = 'MAB'", "UPDATE pieces SET text = 'x' WHERE name = 'MAB'"].entries()) {
    await evenings(2, 12 - 4 * at);
    store.exec(broken);
    await evening(day(11 - 4 * at));
    assert.deepEqual([wrong(), yahoo.asked.whole.length], [[], COUNT]);
    if (at) says(/can't be used/);
    await evening(day(10 - 4 * at));
    assert.deepEqual([wrong(), yahoo.asked.whole.length], [[], COUNT / ROUND]);
  }
});

test("an evening's new days gone from the store are noticed", async () => {
  await evenings(5, 1);
  store.exec(`DELETE FROM pieces WHERE kind = 'changes' AND made LIKE '${day(3)}%'`);
  await evening(day(0));
  assert.deepEqual(wrong(), []);
  says(/can't be used: The history isn't what/);
});

test("a refused question for 20 stocks doesn't end the evening: they come one by one", async () => {
  await evenings(2, 2);
  /** So many questions in a row are refused. */
  const refuse = (left: number, status = 500) => (yahoo.instead = (kind) => (kind === "month" && left-- > 0 ? new Response("", { status }) : undefined));
  refuse(1);
  await evening(day(1));
  // The second time it's answered.
  assert.deepEqual([wrong(), yahoo.asked.whole.length], [[], COUNT / ROUND]);
  refuse(2);
  await evening(day(0));
  assert.deepEqual(wrong(), []);
  says(/20 without an answer/);
});

test("where Yahoo wants fewer questions the evening ends, and nothing of it is kept", async () => {
  await evenings(2, 1);
  yahoo.instead = () => new Response("", { status: 429 });
  await assert.rejects(evening(day(0)), /429/);
  assert.deepEqual([yahoo.asked.whole.length, read()!.day], [0, day(1)]);
  yahoo.instead = undefined;
  await evening(day(0));
  assert.deepEqual(wrong(), []);
});

test("a stock that can't be had goes on as it was, and is whole again the next evening", async () => {
  await evenings(2, 2);
  yahoo.instead = (kind, symbols) => (kind === "month" ? Response.json({ spark: { result: [] } }) : symbols[0] === "MAB" ? new Response("", { status: 500 }) : undefined);
  await evening(day(1));
  assert.deepEqual(wrong(), ["MAB"]);
  assert.equal(barsOf("MAB").at(-1)!.time, day(2));
  yahoo.instead = undefined;
  await evening(day(0));
  assert.deepEqual(wrong(), []);
});

test("a stock that the first stage couldn't have is asked for in the second, and nothing else is", async () => {
  await evenings(2, 1);
  yahoo.instead = (kind, symbols) => (kind === "month" ? Response.json({ spark: { result: [] } }) : symbols[0] === "MAB" ? new Response("", { status: 500 }) : undefined);
  await evening(day(0));
  assert.deepEqual(wrong(), ["MAB"]);
  yahoo.instead = undefined;
  await evening(day(0), 50);
  assert.deepEqual([wrong(), yahoo.asked.month, yahoo.asked.whole, yahoo.asked.other], [[], 1, [], 0]);
});

test("a day that can't be is not kept", async () => {
  await evenings(2, 1);
  // None of them is in its turn.
  yahoo.short.set("MBA", { high: 1, low: 2 }).set("MBB", { volume: -5 }).set("MBC", { close: 0 }).set("MBD", { volume: 0 }).set("MBE", { close: null });
  await evening(day(0));
  assert.deepEqual(wrong(), []);
  assert.deepEqual(yahoo.asked.whole.filter((s) => s.startsWith("MB")), ["MBA", "MBB", "MBC", "MBD", "MBE"]);
});
