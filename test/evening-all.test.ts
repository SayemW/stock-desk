// Evenings with every stock fetched whole, through the kept history as the host has it: what is written stays small, and
// what is read after it is what Yahoo has.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { DatabaseSync } from "node:sqlite";
import { afterEach, beforeEach, mock, test } from "node:test";
import { eveningSql, together, type Evening, type Kept, type Piece } from "../scripts/history-form.ts";
import { barsOf } from "../src/server/bulk.ts";
import { db } from "../src/server/db.ts";
import { takeAll } from "../src/server/evening.ts";
import { DAYS, eveningOf, madeUpYahoo } from "./made-up-yahoo.ts";

const COUNT = 40;
let yahoo: ReturnType<typeof madeUpYahoo>;
let store: DatabaseSync;
beforeEach(() => {
  yahoo = madeUpYahoo(COUNT);
  store = new DatabaseSync(":memory:");
  store.exec(readFileSync("migrations-history/0001_history.sql", "utf8"));
  mock.timers.enable({ apis: ["Date"], now: eveningOf(DAYS[0]!) });
  mock.method(globalThis, "fetch", yahoo.answer);
  mock.method(globalThis, "setTimeout", (then: () => void) => setImmediate(then));
  mock.method(console, "log", () => {});
});
afterEach(() => {
  mock.timers.reset();
  mock.restoreAll();
});

const read = (): Kept | null =>
  together(store.prepare("SELECT made, day FROM evenings").all() as unknown as Kept[], store.prepare("SELECT * FROM pieces").all() as unknown as Piece[]);
const day = (fromEnd: number) => DAYS.at(-1 - fromEnd)!;

async function evening(fromEnd: number, minute = 30): Promise<Evening> {
  const session = day(fromEnd), kept = read();
  yahoo.now = session;
  yahoo.asked.whole = [];
  mock.timers.setTime(eveningOf(session));
  db.exec("DELETE FROM prices; DELETE FROM found_splits; DELETE FROM open_jumps");
  const prices = await takeAll(yahoo.names, session, kept?.stocks ?? new Map());
  const made: Evening = { made: `${session}T22:${minute}`, day: session, ...prices, beside: {}, symbols: yahoo.names.filter((s) => prices.whole.has(s) || prices.changed.has(s) || kept?.stocks.has(s)) };
  store.exec(eveningSql(made, kept));
  return made;
}
/** The stocks whose days, in this evening's own store or in the history, aren't those that Yahoo has. */
function wrong(): string[] {
  const kept = read()!.stocks;
  return yahoo.names.filter((s) => {
    const right = JSON.stringify(yahoo.whole(s).bars);
    return JSON.stringify(barsOf(s)) !== right || JSON.stringify(kept.get(s)!.bars) !== right;
  });
}

test("each evening asks for every stock, and writes the new day of each alone", async () => {
  assert.equal((await evening(3)).whole.size, COUNT);
  for (const i of [2, 1, 0]) {
    const { whole, changed } = await evening(i);
    assert.deepEqual([yahoo.asked.whole.length, whole.size, changed.size, wrong()], [COUNT, 0, COUNT, []]);
    assert.ok([...changed.values()].every((days) => days.length === 1 && days[0]!.time === day(i)));
  }
});

test("a second round of the same evening writes only what Yahoo has mended since", async () => {
  await evening(1);
  await evening(0);
  const stock = yahoo.stocks.get("MAB")!;
  stock.bars = stock.bars.with(-1, { ...stock.bars.at(-1)!, volume: 999_999 });
  const { whole, changed } = await evening(0, 50);
  assert.deepEqual([whole.size, [...changed].filter(([, days]) => days.length).map(([symbol, days]) => [symbol, days.length]), wrong()], [0, [["MAB", 1]], []]);
});

test("a split and an old day that Yahoo has changed are written whole, or by their day", async () => {
  await evening(1);
  const split = yahoo.stocks.get("MAA")!, last = split.bars.at(-1)!;
  split.splits.push({ date: day(0), ratio: 2, known: day(0) });
  split.bars = split.bars.with(-1, { ...last, open: last.open / 2, high: last.high / 2, low: last.low / 2, close: last.close / 2, volume: last.volume * 2 });
  const old = yahoo.stocks.get("MAC")!;
  old.bars = old.bars.with(30, { ...old.bars[30]!, volume: 5 });
  const { whole, changed } = await evening(0);
  assert.deepEqual([[...whole.keys()], changed.get("MAC")!.map((b) => b.time)], [["MAA"], [DAYS[30], day(0)]]);
  assert.deepEqual(wrong(), []);
});

test("a volume that Yahoo no longer gives stays as the round before had it", async () => {
  await evening(1);
  await evening(0);
  const had = structuredClone(yahoo.whole("MAB").bars), stock = yahoo.stocks.get("MAB")!;
  stock.bars = stock.bars.with(-1, { ...stock.bars.at(-1)!, volume: 0 });
  const { changed } = await evening(0, 50);
  assert.deepEqual([changed.get("MAB"), barsOf("MAB"), read()!.stocks.get("MAB")!.bars], [[], had, had]);
});

test("a stock that can't be had is asked for once more, goes on as it was, and comes right the next evening", async () => {
  await evening(2);
  yahoo.instead = (kind, [symbol]) => (kind === "whole" && symbol === "MAB" ? new Response("", { status: 500 }) : undefined);
  await evening(1);
  assert.deepEqual([wrong(), barsOf("MAB").at(-1)!.time, yahoo.asked.whole.filter((s) => s === "MAB").length >= 2], [["MAB"], day(2), true]);
  yahoo.instead = undefined;
  await evening(0);
  assert.deepEqual(wrong(), []);
});
