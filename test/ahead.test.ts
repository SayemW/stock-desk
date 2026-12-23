import assert from "node:assert/strict";
import { test } from "node:test";
import { likely, makeAhead, makePace } from "../src/web/ahead.ts";

const order = [..."ABCDEFGHIJ"];

test("the next ones in the direction one moves, then those behind", () => {
  const reach = { ahead: 3, behind: 2, whole: 0 };
  assert.deepEqual(likely(order, "D", 1, reach), [..."EFGCB"]);
  assert.deepEqual(likely(order, "D", -1, reach), [..."CBAEF"]);
  assert.deepEqual(likely(order, "J", 1, reach), [..."ABCIH"], "over the end to the beginning");
  assert.deepEqual(likely(order, "Z", 1, reach), [..."ABC"], "the open stock isn't in the table");
  assert.deepEqual(likely([], "Z", 1, reach), []);
});

test("a short list to its end, and none twice", () => {
  assert.deepEqual(likely(order, "D", 1, { ahead: 3, behind: 2, whole: 10 }), [..."EFGCBHIJA"]);
  assert.deepEqual(likely(["A", "B"], "A", 1, { ahead: 20, behind: 5, whole: 100 }), ["B"]);
});

/** Loads that end when the test says so. */
function held() {
  const begun: string[] = [], ends: { done: () => void; fail: (error: Error) => void }[] = [];
  const load = (symbols: readonly string[]) => {
    begun.push(symbols.join(""));
    return new Promise<void>((done, fail) => ends.push({ done, fail }));
  };
  const end = async (at: number, how: "done" | "fail" = "done") => {
    ends[at]![how](new Error("refused"));
    await new Promise((go) => setImmediate(go));
  };
  return { begun, load, end };
}
const many = (count: number, from = 0) => Array.from({ length: count }, (_, i) => String.fromCodePoint(0x100 + from + i));

test("many in one request, few requests at a time, and what waited goes when others are wanted", async () => {
  const { begun, load, end } = held(), ahead = makeAhead(load, 2), list = many(90);
  ahead.want(list);
  assert.deepEqual(begun.map((one) => one.length), [25, 25]);
  ahead.want(["X", list[0]!, "Y"]);
  await end(0);
  assert.deepEqual(begun.slice(2), ["XY"], "the rest of the list isn't wanted any more, and its first is there");
});

test("going on through a table asks again only when few are left", () => {
  const { begun, load } = held(), ahead = makeAhead(load, 9), list = many(60);
  for (let at = 0; at < 30; at++) ahead.want(list.slice(at + 1, at + 21));
  assert.deepEqual(begun.map((one) => one.length), [20, 11, 11]);
  assert.equal(new Set(begun.join("")).size, 42, "none twice");
});

test("the one under the pointer doesn't wait for the others", () => {
  const { begun, load } = held(), ahead = makeAhead(load, 1);
  ahead.want([..."AB"]);
  ahead.now(["P"]);
  ahead.now(["A"]);
  assert.deepEqual(begun, ["AB", "P"]);
});

test("a refusal stops the rest until something is wanted again, and another day begins anew", async () => {
  const { begun, load, end } = held(), ahead = makeAhead(load, 1);
  ahead.want(many(40));
  await end(0, "fail");
  assert.equal(begun.length, 1);
  ahead.want([..."AB"]);
  await end(1);
  ahead.want([..."AB"]);
  assert.equal(begun.length, 2, "both are there");
  ahead.forget();
  ahead.want([..."AB"]);
  assert.deepEqual(begun.slice(1), ["AB", "AB"]);
});

/** Goes through a long table, a step each `every` ms, with requests that take `takes` ms. How many stocks weren't there when they were opened, and how many were fetched. */
function walk({ every, takes, steps }: { every: number; takes: number; steps: number }) {
  let now = 0;
  const list = many(400), there = new Map<string, number>(), ends: { at: number; done: () => void }[] = [];
  // Ends at once when its time has come, as here nothing really waits.
  const load = (symbols: readonly string[]) => {
    for (const symbol of symbols) there.set(symbol, now + takes);
    return { catch: () => ({ finally: (done: () => void) => void ends.push({ at: now + takes, done }) }) } as unknown as Promise<void>;
  };
  const ahead = makeAhead(load), paceOf = makePace(() => now);
  let late = 0;
  const look = (at: number) => {
    const { ahead: far, enough } = paceOf(list[at]!);
    ahead.want(likely(list, list[at]!, 1, { ahead: far, behind: 5, whole: 0 }), enough);
  };
  look(150);
  // The page has been open for a while.
  const pass = (ms: number) => {
    for (const until = now + ms; now < until;) {
      now += 10;
      for (const end of ends.filter(({ at }) => at <= now)) { ends.splice(ends.indexOf(end), 1); end.done(); }
    }
  };
  pass(10_000);
  for (let step = 1; step <= steps; step++) {
    if ((there.get(list[150 + step]!) ?? Infinity) > now) late++;
    look(150 + step);
    pass(every);
  }
  return { late, fetched: there.size };
}

test("fast through a table from its middle, each stock is there before it's opened, also when requests are slow", () => {
  assert.deepEqual(walk({ every: 100, takes: 300, steps: 60 }).late, 0);
  assert.deepEqual(walk({ every: 100, takes: 1700, steps: 60 }).late, 0);
  assert.deepEqual(walk({ every: 100, takes: 1700, steps: 200 }).late, 0);
});

test("only somebody who goes fast has more fetched", () => {
  assert.ok(walk({ every: 1000, takes: 300, steps: 60 }).fetched <= 25 + 60);
  const looked = makePace(() => 0);
  assert.deepEqual([looked("A"), looked("A"), looked("A")].map(({ ahead }) => ahead), [20, 20, 20], "looking again at the same stock is no step");
});
