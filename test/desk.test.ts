import assert from "node:assert/strict";
import { test } from "node:test";
import { shortTable, type Table } from "../src/shared/files.ts";
import type { Rule, ScreenResult, StockValues, TableValues } from "../src/shared/measure-types.ts";
import type { Report, SymbolInfo } from "../src/shared/types.ts";
import { makeDesk } from "../src/web/desk.ts";
import { Refused } from "../src/web/own.ts";

const DAY = "2026-12-21", base = { asOf: DAY, updated: "2026-12-21T22:30:00.000Z", symbols: ["AVGO", "KO", "NEW"], names: ["Broadcom Inc.", "Coca-Cola Company", "Newcomer"] };
const files: Record<string, Table> = {
  first: { ...base, columns: {
    priceDay: [DAY, DAY, DAY], partial: [false, false, false], epsEstimated: [null, null, null], exchange: ["Nasdaq", "NYSE", "NYSE"], companyRead: [true, true, false],
    price: [380, 70, 12], change: [-2.7, 0.1, 4], combined: [97, 60, null], strength12: [85, 40, null], earnings: [98, 55, null],
    avgVolume: [3e7, 1e7, 2e6], offHigh: [-21, -5, 0], volumeVsAverage: [-20, 5, 90], epsChange0: [84, null, null], salesChange0: [96, 5, null], vsAverage: [12, -1, null],
  } },
  table: { ...base, columns: { "changeOver:12:m": [60, 10, null], reported: ["2026-12-17", null, null], sinceResults: [4, null, null], resultsFiled: [true, null, null], netMargin: [40, 23, null] } },
  "period/changeOver-37d": { ...base, columns: { "changeOver:37:d": [15, 2, null] } },
};

function desk() {
  const fetched: string[] = [];
  let down = false;
  const answer = makeDesk(async (name) => {
    fetched.push(name);
    if (down) throw new TypeError("no connection");
    if (!files[name]) throw new Refused(404, "Not found");
    return JSON.parse(JSON.stringify(shortTable(files[name])));
  });
  const ask = <T>(path: string, payload?: unknown) => answer(path, payload) as Promise<T>;
  return { ask, answer, fetched, line: (isDown: boolean) => { down = isDown; } };
}
const above = (measure: string, min: number, rest: Partial<Rule> = {}): Rule => ({ measure, min, ...rest });

test("the first part answers what is usual, and each file is fetched once and only when it's needed", async () => {
  const { ask, fetched } = desk();
  const [list, found] = await Promise.all([
    ask<TableValues>("values", { symbols: ["KO", "NEW"], ids: ["price", "epsChange0", "vsAverage:50:d"] }),
    ask<ScreenResult>("screen", { rules: [above("strength12", 80), above("vsAverage", 0, { n: 50, unit: "d" })], columns: ["price"] }),
  ]);
  assert.deepEqual(list.rows.map((r) => r.values), [{ price: 70, epsChange0: null, "vsAverage:50:d": -1 }, { price: 12, "vsAverage:50:d": null }]);
  assert.deepEqual(found.rows.map((r) => r.symbol), ["AVGO"]);
  assert.deepEqual(fetched, ["first"]);
  assert.equal((await ask<ScreenResult>("screen", { rules: [above("netMargin", 30)] })).rows.length, 1);
  assert.equal((await ask<StockValues>("values/AVGO")).values.netMargin, 40);
  assert.deepEqual(fetched, ["first", "table"]);
});

test("a length of its own comes from its file, and one that nobody made is said to be missing", async () => {
  const { ask, fetched } = desk();
  const rule = above("changeOver", 10, { n: 37, unit: "d" });
  assert.deepEqual((await ask<ScreenResult>("screen", { rules: [rule] })).rows.map((r) => r.symbol), ["AVGO"]);
  assert.ok(fetched.includes("period/changeOver-37d"));
  await assert.rejects(ask("screen", { rules: [{ ...rule, n: 38 }] }), /isn't worked out for 38 days/);
});

test("reports, one stock and the search come from the table", async () => {
  const { ask } = desk();
  const report = await ask<Report>("reports/just-reported");
  assert.deepEqual([report.rows.map((r) => [r.symbol, r.yearChange]), report.complete], [[["AVGO", 60]], true]);
  assert.deepEqual((await ask<SymbolInfo[]>("search?q=coca%20cola")), [{ symbol: "KO", name: "Coca-Cola Company", exchange: "NYSE" }]);
  const one = await ask<StockValues>("values/NEW");
  assert.deepEqual([one.asOf, one.name, one.values.price, one.values.combined, one.values.beta], [DAY, "Newcomer", 12, null, null]);
  await assert.rejects(ask("values/NOPE"), (error) => error instanceof Refused && error.status === 404);
});

test("what no file has is left to the server, and wrong questions are refused as there", async () => {
  const { ask, answer, fetched } = desk();
  for (const path of ["watch", "live", "news/AVGO", "own", "reports/new-highs", "reports/toString"]) assert.equal(answer(path), null);
  await assert.rejects(ask("screen", { rules: [{ measure: "nothing" }] }), (error) => error instanceof Refused && error.status === 400);
  assert.deepEqual(fetched, []);
});

test("a file that couldn't be fetched is asked for again", async () => {
  const { ask, line } = desk();
  line(true);
  await assert.rejects(ask("values/KO"), /no connection/);
  line(false);
  assert.equal((await ask<StockValues>("values/KO")).values.price, 70);
});
