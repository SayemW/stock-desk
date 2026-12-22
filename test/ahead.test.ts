import assert from "node:assert/strict";
import { test } from "node:test";
import { likely, makeAhead } from "../src/web/ahead.ts";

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
  const begun: string[] = [], ends = new Map<string, { done: () => void; fail: () => void }>();
  const load = (symbol: string) => {
    begun.push(symbol);
    return new Promise<void>((done, fail) => ends.set(symbol, { done, fail: () => fail(new Error("refused")) }));
  };
  const end = async (symbol: string, how: "done" | "fail" = "done") => {
    ends.get(symbol)![how]();
    await new Promise((go) => setImmediate(go));
  };
  return { begun, load, end };
}

test("few at a time, each once, and what waited goes when others are wanted", async () => {
  const { begun, load, end } = held(), ahead = makeAhead(load, 2);
  ahead.want([..."ABCD"]);
  assert.deepEqual(begun, ["A", "B"]);
  ahead.want([..."BXY"]);
  await end("A");
  assert.deepEqual(begun, ["A", "B", "X"], "C and D aren't wanted any more, and B is on its way");
  ahead.first("P");
  await end("B");
  assert.deepEqual(begun, ["A", "B", "X", "P"], "the pointer goes first");
  ahead.want(["A"]);
  await end("X");
  assert.equal(begun.length, 4, "A is there");
  ahead.forget();
  ahead.want(["A"]);
  assert.deepEqual(begun.slice(4), ["A"], "of another day");
});

test("one that fails stops the rest, until something is wanted again", async () => {
  const { begun, load, end } = held(), ahead = makeAhead(load, 1);
  ahead.want([..."ABC"]);
  await end("A", "fail");
  assert.deepEqual(begun, ["A"]);
  ahead.want([..."AB"]);
  assert.deepEqual(begun, ["A", "A"]);
});
