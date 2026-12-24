import assert from "node:assert/strict";
import { test } from "node:test";
import { shortTable, type Table } from "../src/shared/files.ts";
import type { Rule, ScreenResult, TableValues } from "../src/shared/measure-types.ts";
import type { Report, Row, SymbolInfo } from "../src/shared/types.ts";
import { makeDesk } from "../src/web/desk.ts";
import { Refused } from "../src/web/own.ts";

const DAY = "2026-12-21", base = { asOf: DAY, updated: "2026-12-21T22:30:00.000Z", symbols: ["AVGO", "KO", "NEW"], names: ["Broadcom Inc.", "Coca-Cola Company", "Newcomer"] };
const files: Record<string, Table> = {
  first: { ...base, columns: {
    priceDay: [DAY, DAY, DAY], partial: [false, false, false], epsEstimated: [null, null, null], exchange: ["Nasdaq", "NYSE", "NYSE"], companyRead: [true, true, false],
    price: [380, 70, 12], change: [-2.7, 0.1, 4], combined: [97, 60, null], strength12: [85, 40, null], earnings: [98, 55, null],
    avgVolume: [3e7, 1e7, 2e6], offHigh: [-21, -5, 0], volumeVsAverage: [-20, 5, 90], epsChange0: [84, null, null], salesChange0: [96, 5, null], vsAverage: [12, -1, null],
  } },
  table: { ...base, columns: { "changeOver:12:m": [60, 10, null], reported: ["2026-12-17", null, null], sinceResults: [4, null, null], resultsFiled: [true, null, null], netMargin: [40, 23, null], "year:netMargin": [null, null, null], beforeDay: [null, DAY, null], beforeClose: [null, 69, null], beforeRanges: [null, null, null] } },
  "period/vsAverage-200d": { ...base, columns: { "vsAverage:200:d": [25, null, null] } },
  "period/changeOver-20d": { ...base, columns: { "changeOver:20:d": [15, 2, null] } },
};
const LISTS = { "new-highs": ["NEW", "AVGO"], "volume-leaders": [] };

const made = (table: Table) => JSON.parse(JSON.stringify(shortTable(table))) as unknown;

function desk(night = () => files) {
  const fetched: string[] = [];
  let down = false;
  const answer = makeDesk(async (name) => {
    fetched.push(name);
    if (down) throw new TypeError("no connection");
    if (name === "reports") return LISTS;
    const file = night()[name];
    if (!file) throw new Refused(404, "Not found");
    return made(file);
  });
  const ask = <T>(path: string, payload?: unknown) => answer(path, payload) as Promise<T>;
  return { ask, answer, fetched, line: (isDown: boolean) => { down = isDown; } };
}
const above = (measure: string, min: number, rest: Partial<Rule> = {}): Rule => ({ measure, min, ...rest });

test("the first part answers what is usual, and each file is fetched once and only when it's needed", async () => {
  const { ask, fetched } = desk();
  const found = await ask<ScreenResult>("screen", { rules: [above("strength12", 80), above("vsAverage", 0, { n: 50, unit: "d" })], columns: ["price"] });
  assert.deepEqual(found.rows.map((r) => r.symbol), ["AVGO"]);
  assert.deepEqual(fetched, ["first"]);
  // A list also needs the last full day's sums, for its live volume.
  const list = await ask<TableValues>("values", { symbols: ["KO", "NEW"], ids: ["price", "epsChange0", "vsAverage:50:d"] });
  assert.deepEqual(list.rows.map((r) => r.values), [{ price: 70, epsChange0: null, "vsAverage:50:d": -1 }, { price: 12, "vsAverage:50:d": null }]);
  assert.deepEqual(list.rows.map((r) => r.before), [{ day: DAY, close: 69, fifty: null, ranges: null }, null]);
  assert.equal((await ask<ScreenResult>("screen", { rules: [above("netMargin", 30)] })).rows.length, 1);
  assert.equal((await ask<Row>("row/AVGO")).yearChange, 60);
  assert.deepEqual(fetched, ["first", "table"]);
});

test("a length of its own comes from its file, and one that nobody made is said to be missing", async () => {
  const { ask, fetched } = desk();
  const rule = above("changeOver", 10, { n: 20, unit: "d" });
  assert.deepEqual((await ask<ScreenResult>("screen", { rules: [rule] })).rows.map((r) => r.symbol), ["AVGO"]);
  assert.ok(fetched.includes("period/changeOver-20d"));
  // Four weeks are the same file, and a column that nobody made is only blank.
  const list = await ask<TableValues>("values", { symbols: ["AVGO"], ids: ["price", "changeOver:4:w", "changeOver:37:d"] });
  assert.deepEqual(list.rows[0]!.values, { price: 380, "changeOver:4:w": 15 });
  assert.deepEqual(fetched, ["first", "table", "period/changeOver-20d"]);
  await assert.rejects(ask("screen", { rules: [{ ...rule, n: 37 }] }), /isn't worked out for 37 days/);
});

test("reports, one stock and the search come from the table", async () => {
  const { ask } = desk();
  const report = await ask<Report>("reports/just-reported");
  assert.deepEqual([report.rows.map((r) => [r.symbol, r.yearChange]), report.complete], [[["AVGO", 60]], true]);
  assert.deepEqual((await ask<SymbolInfo[]>("search?q=coca%20cola")), [{ symbol: "KO", name: "Coca-Cola Company", exchange: "NYSE" }]);
  const one = await ask<Row>("row/NEW");
  assert.deepEqual([one.name, one.price, one.yearChange, one.epsChange], ["Newcomer", 12, null, null]);
  await assert.rejects(ask("row/NOPE"), (error) => error instanceof Refused && error.status === 404);
});

test("an alert's stocks have the last close and both averages", async () => {
  const { ask } = desk(), fetchedAt = Date.parse(base.updated);
  assert.deepEqual(await ask("alert-quotes?symbol=AVGO&symbol=KO&symbol=NEW&symbol=GONE"), {
    AVGO: { fetchedAt, date: DAY, price: 380, sma50: 380 / 1.12, sma200: 304 },
    KO: { fetchedAt, date: DAY, price: 70, sma50: 70 / 0.99, sma200: null },
    NEW: { fetchedAt, date: DAY, price: 12, sma50: null, sma200: null }, GONE: null,
  });
});

test("new highs and volume increases keep the order they were found in", async () => {
  const { ask } = desk(), highs = await ask<Report>("reports/new-highs"), { rows } = await ask<Report>("reports/volume-leaders");
  assert.deepEqual([highs.rows.map((r) => [r.symbol, r.price, r.epsChange]), highs.covered, highs.asOf, rows], [[["NEW", 12, null], ["AVGO", 380, 84]], 3, DAY, []]);
});

test("what no file has is left to the server, and wrong questions are refused as there", async () => {
  const { ask, answer, fetched } = desk();
  for (const path of ["watch", "live", "news/AVGO", "own", "toString", "values/^G-SOFTWARE", "row/^G-SOFTWARE", "reports/near-buy-point", "reports/toString"]) assert.equal(answer(path), null);
  await assert.rejects(ask("screen", { rules: [{ measure: "nothing" }] }), (error) => error instanceof Refused && error.status === 400);
  assert.deepEqual(fetched, []);
});

test("a file that couldn't be fetched is asked for again", async () => {
  const { ask, line } = desk();
  line(true);
  await assert.rejects(ask("row/KO"), /no connection/);
  line(false);
  assert.equal((await ask<Row>("row/KO")).price, 70);
});

/** The next night, in which a new stock has moved every place after it. */
const next = Object.fromEntries(Object.entries(files).map(([name, { columns }]) => [name, {
  asOf: "2026-12-22", updated: "2026-12-22T22:30:00.000Z",
  symbols: ["AAB", ...base.symbols], names: ["Another", ...base.names],
  columns: Object.fromEntries(Object.entries(columns).map(([key, column]) => [key, [key === "netMargin" ? 99 : null, ...column]])),
}])) as Record<string, Table>;

for (const [what, then] of [["replaced", next], ["taken away", { first: next.first!, table: next.table! }]] as const) {
  test(`a page left open begins again where the night's files were ${what}, and never mixes two nights`, async () => {
    let now: Record<string, Table> = files;
    const { ask, fetched } = desk(() => now), margins = () => ask<TableValues>("values", { symbols: ["AVGO", "KO"], ids: ["netMargin", "price"] });
    await ask("search?q=ko");
    now = what === "replaced" ? then : { first: next.first! };
    if (what === "taken away") {
      await assert.rejects(margins(), /just being replaced/);
      now = then;
    }
    const [one, two] = await Promise.all([margins(), margins()]);
    assert.deepEqual(one.rows.map((r) => r.values), [{ netMargin: 40, price: 380 }, { netMargin: 23, price: 70 }]);
    assert.deepEqual([two.rows, one.updated], [one.rows, next.first!.updated]);
    if (what === "replaced") assert.deepEqual(fetched, ["first", "etfs", "table", "first", "table"]);
  });
}

test("the other files may leave out the stocks, which the first part has", async () => {
  const { ask } = desk(() => ({ ...files, table: { ...files.table!, symbols: [], names: [] } }));
  assert.equal((await ask<Row>("row/KO")).yearChange, 10);
});
