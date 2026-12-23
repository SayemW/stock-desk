import assert from "node:assert/strict";
import test from "node:test";
import { gate, overAll, uncounted } from "../scripts/owner-gate.ts";
import { counted, positionsOf } from "../scripts/owner-releases.ts";
import type { OwnerFile } from "../src/shared/owners.ts";

const DAY = "2026-06-30", STOCKS = 2000;
/** `now` and `before`: a stock's shares in funds, null where none has it. */
function count(now: (i: number) => number | null, before: (i: number) => number | null = () => 1000, funds = 60): OwnerFile {
  const shares = (n: number | null): [number, number, number] | null => (n === null ? null : [0, n, 0]);
  return {
    quarters: [{ day: DAY, funds: 9000 }, { day: "2026-03-31", funds: 9000 }],
    stocks: Object.fromEntries(Array.from({ length: STOCKS }, (_, i) => [`S${i}`, {
      funds: [now(i) === null ? null : funds, before(i) === null ? null : funds], shares: [shares(now(i)), shares(before(i))], largest: [],
    }])),
  };
}
const companies = new Map(Array.from({ length: STOCKS }, (_, i) => [`S${i}`, [{ from: "2026-07-20", shares: 4000 }]]));

test("a usual quarter can be published", () => {
  assert.deepEqual(gate(count((i) => (i < 20 ? null : i < 60 ? 3000 : i < 80 ? 4100 : 1040)), companies), []);
});

test("one where most stocks moved, many doubled or many are gone can't", () => {
  assert.match(gate(count(() => 1300), companies).join(), /^The stock in the middle moved by a factor of 1\.30$/);
  assert.match(gate(count((i) => (i < 150 ? 400 : 1000)), companies).join(), /^Doubled or halved: 150 of 2000 \(7\.5%\)$/);
  assert.match(gate(count((i) => (i < 150 ? null : 1000)), companies).join(), /^No fund has them any more: 150 of 2000/);
  assert.match(gate(count(() => 1000, () => null), companies).join(), /^Only 0 stocks were held/);
});

test("nor one where funds would have more than all shares, or where that can't be told", () => {
  const file = count((i) => (i < 50 ? 4100 + i : 1000), (i) => (i < 50 ? 4000 : 1000));
  assert.deepEqual(gate(file, companies), ["Funds would have more than all shares: 50 of 2000 (2.5%)"]);
  assert.equal(overAll(file, companies).over[0]!.symbol, "S49");
  assert.deepEqual(gate(file, new Map()), ["Only 0 stocks have a share count to compare with"]);
});

test("the first quarter has none before it to compare with", () => {
  const file = count(() => 1000, () => null);
  assert.deepEqual(gate({ ...file, quarters: file.quarters.slice(0, 1) }, companies), []);
});

test("new is what SEC lists and nobody has counted, and a page that stopped is noticed", () => {
  const listed = [{ day: DAY }, { day: "2026-03-31" }], now = Date.parse("2026-10-11");
  const names = ["manifest.json", positionsOf("2026-03-31"), "positions-2026-06-30.parquet", "positions-3-2026-06-30.txt"];
  assert.deepEqual(uncounted(listed, counted(names), now), [DAY]);
  assert.deepEqual(uncounted(listed, [DAY, "2026-03-31"], now), []);
  assert.throws(() => uncounted([], [], now), /lists no files/);
  assert.throws(() => uncounted(listed, [DAY], Date.parse("2027-03-01")), /Has the page moved/);
});
