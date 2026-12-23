import assert from "node:assert/strict";
import { test } from "node:test";
import type { Rule } from "../src/shared/measure-types.ts";
import { validRule } from "../src/shared/measures.ts";
import { readTable, shortTable } from "../src/shared/files.ts";
import { fromTable, readScreen, screen } from "../src/shared/stocks.ts";
import { makeRunner, scarce } from "../src/web/run-screen.ts";

const DAY = "2026-12-21", symbols = ["A", "B", "C", "D"];
const stocks = fromTable(readTable(shortTable({
  asOf: DAY, updated: "", symbols, names: symbols,
  columns: { priceDay: symbols.map(() => DAY), price: [10, 20, 30, 40], firstTrade: [null, null, null, null] },
})));
const isIn = (of: string, is = true): Rule => ({ measure: "in", of, is });
const above = (min: number): Rule => ({ measure: "price", min });

/** The page with these screens, by id; every screen sent has to be one the server takes. */
function page(screens: Record<string, Rule[]>) {
  let asked = 0;
  const { run, setsOf } = makeRunner({
    async run(input) {
      asked++;
      const read = readScreen(JSON.parse(JSON.stringify(input)));
      if (typeof read === "string") throw new Error(read);
      return screen(stocks, read);
    },
    ranking: async () => false,
    lists: async () => [{ id: 1, symbols: ["A", "B", "GONE"] }],
    flags: () => new Map([["B", 1], ["D", 3]]),
    report: async (name) => (name === "new-highs" ? ["C", "D"] : []),
    screens: () => Object.entries(screens).map(([id, rules]) => ({ id, name: id.toUpperCase(), rules })),
  });
  const found = async (rules: Rule[], within?: string[]) => (await run(rules, ["price"], () => true, within)).rows.map((r) => r.symbol).join("");
  return { found, run, setsOf, asked: () => asked };
}

test("the Checklist gets the stocks of what its rules name, and asks for no more", async () => {
  const { setsOf, asked } = page({ dear: [above(20)] });
  assert.deepEqual(await setsOf([isIn("list:1"), isIn("screen:dear", false), above(5)], () => true), { "list:1": ["A", "B", "GONE"], "screen:dear": ["B", "C", "D"] });
  assert.equal(asked(), 1);
  assert.deepEqual(await setsOf([above(5)], () => true), {});
});

test("a stock is in or not in a list, the flagged ones, a report or another screen", async () => {
  const { found, run } = page({ dear: [above(20)] });
  assert.equal(await found([isIn("list:1")]), "AB");
  assert.equal(await found([isIn("list:1", false)]), "CD");
  assert.equal(await found([isIn("flags:any")]), "BD");
  assert.equal(await found([isIn("flags:3")]), "D");
  assert.equal(await found([isIn("report:new-highs"), isIn("flags:any", false)]), "C");
  assert.equal(await found([isIn("screen:dear"), isIn("report:new-highs", false)]), "B");
  const { after, rows } = await run([above(20), isIn("flags:any")], ["price"], () => true);
  assert.deepEqual([after, rows[0]], [[3, 2], { symbol: "B", name: "B", values: { price: 20 } }]);
});

test("screens may name each other in a row, but not in a circle", async () => {
  const { found, asked } = page({ one: [isIn("screen:two"), above(20)], two: [isIn("screen:three", false)], three: [above(40)], a: [isIn("screen:b")], b: [isIn("screen:a")], self: [isIn("screen:self")] });
  assert.equal(await found([isIn("screen:one")]), "BC");
  const before = asked();
  await assert.rejects(found([isIn("screen:a")]), /circle: “A”, “B”, “A”/);
  // The one being edited counts as it will be, not as it was saved.
  await assert.rejects(found([isIn("screen:b")], ["a"]), /circle: “A”, “B”, “A”/);
  await assert.rejects(found([isIn("screen:self")]), /circle: “SELF”, “SELF”/);
  assert.equal(asked(), before);
});

test("a list or a screen that is gone gives a sentence, not a result", async () => {
  const { found } = page({});
  await assert.rejects(found([isIn("list:2", false)]), /is gone/);
  await assert.rejects(found([isIn("screen:old")]), /is gone/);
});

test("a rule on what is known of no stock is told apart from one that no stock meets", async () => {
  const { run } = page({});
  const result = await run([{ measure: "firstTrade", from: "2020-01-01" }, above(99)], [], () => true);
  assert.deepEqual([result.after, result.known, [...scarce(result)]], [[0, 0], [0, 4], [0]]);
  assert.equal(scarce({ known: [], total: 0 }).size, 0);
});

test("such a rule has to say what it means, and its stocks have to come along", () => {
  assert.ok(validRule(isIn("list:1")));
  for (const wrong of [{ measure: "in", is: true }, { measure: "in", of: "list:1" }, { measure: "in", of: "list:", is: true }, { measure: "in", of: "other:1", is: true }]) assert.equal(validRule(wrong), false);
  for (const sets of [undefined, null, {}, { "list:1": "AB" }, { "list:1": [1] }]) assert.match(String(readScreen({ rules: [isIn("list:1")], sets })), /weren't sent/);
});
