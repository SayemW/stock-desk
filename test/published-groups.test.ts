import assert from "node:assert/strict";
import { test } from "node:test";
import { readPublished, toPublish, type Standing } from "../src/shared/published-groups.ts";

const group = (rank: number, stocks: number) => ({ rank, of: 2, stocks, score: 0.123 });
const standings = new Map<string, Standing>([
  ["LOW", { name: "Banks", group: group(2, 1), rankBefore: 1 }],
  ["A", { name: "Chips", group: group(1, 2), rankBefore: null }],
  ["B", { name: "Chips", group: group(1, 2), rankBefore: null }],
  ["FEW", { name: "Thin", rankBefore: null }],
]);

test("of the groups only names and ranks are published, and which stocks are in them", () => {
  // The whole text, so that no other field gets into the public file unseen.
  const more = new Map([...standings].map(([symbol, s]) => [symbol, { ...s, price: 12.5, marketValue: 9e9 }]));
  assert.equal(JSON.stringify(toPublish(more)), JSON.stringify({
    groups: [{ name: "Chips", rank: 1, before: null }, { name: "Banks", rank: 2, before: 1 }, { name: "Thin", rank: null, before: null }],
    of: { LOW: 1, A: 0, B: 0, FEW: 2 },
  }));
});

test("what was published reads as it was, but for the return", () => {
  const back = readPublished(JSON.parse(JSON.stringify(toPublish(standings))))!;
  const without = [...standings].map(([symbol, s]) => [symbol, s.group ? { ...s, group: { ...s.group, score: null } } : s]);
  assert.deepEqual([...back], without);
});

test("a build without groups, or with some in another form, gives none", () => {
  const good = toPublish(standings);
  for (const wrong of [undefined, null, {}, [], { groups: [], of: {} }, { ...good, of: null }, { ...good, of: { A: 7 } }, { ...good, of: { A: "length" } }, { ...good, groups: [{ name: "X", rank: "1", before: null }] }, { ...good, groups: [null] }]) {
    assert.equal(readPublished(wrong), undefined);
  }
});
