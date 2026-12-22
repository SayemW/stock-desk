import assert from "node:assert/strict";
import { test } from "node:test";
import { shortBars, shortTable } from "../src/shared/files.ts";
import type { GroupRow, Groups, InGroup } from "../src/shared/industry.ts";
import type { Bar, History, Report } from "../src/shared/types.ts";
import { makeDesk } from "../src/web/desk.ts";
import { Refused } from "../src/web/own.ts";

const DAY = "2026-12-21", UPDATED = `${DAY}T22:30:00.000Z`, symbols = ["AAA", "BBB", "CCC", "DDD"];
const bars: Bar[] = [100, 101.5].map((close, i) => ({ time: `2026-12-${18 + i * 3}`, open: close, high: close, low: close, close, volume: 5000 }));
const group = (symbol: string, name: string, sector: string) => ({ symbol, name, sector, rank: 1, rating: 99 }) as GroupRow;
const files: Record<string, unknown> = {
  first: shortTable({ asOf: DAY, updated: UPDATED, symbols, names: symbols.map((s) => `${s} Inc.`), columns: {
    groupName: ["Software", "Software", "Banks", null], combined: [80, 95, 60, null], strength12: [70, 90, 50, null], earnings: [90, 85, null, null],
    price: [10, 20, 30, 40], change: [1, 2, 3, 4], priceDay: symbols.map(() => DAY),
  } }),
  table: shortTable({ asOf: DAY, updated: UPDATED, symbols: [], names: [], columns: { pressure: ["A", "C", "B", null], business: ["B", "A", null, null], "changeOver:12:m": [5, 6, 7, 8] } }),
  groups: { groups: [group("^G-SOFTWARE", "Software", "Technology"), group("^G-BANKS", "Banks", "Finance")], asOf: DAY, complete: true } satisfies Groups,
  "group/^G-SOFTWARE": shortBars(bars),
  market: { day: DAY, updated: UPDATED },
};
const answer = makeDesk(async (name) => {
  if (!Object.hasOwn(files, name)) throw new Refused(404, "Not found");
  return structuredClone(files[name]);
});
const ask = <T>(path: string) => answer(path) as Promise<T>;
const missing = (error: unknown) => error instanceof Refused && error.status === 404;

test("the groups, and a group's index as a chart shows it", async () => {
  assert.equal((await ask<Groups>("groups")).groups.length, 2);
  const found = await ask<History>("history/^G-SOFTWARE");
  assert.deepEqual([found.symbol, found.bars, found.fetchedAt, found.older], ["^G-SOFTWARE", bars, UPDATED, undefined]);
  await assert.rejects(ask("history/^G-NOPE"), missing);
});

test("where a stock stands in its group", async () => {
  const { group: name, places } = await ask<InGroup>("industry/AAA");
  assert.equal(name, "Software");
  assert.deepEqual(places.map(({ measure, place, of }) => [measure, place, of]), [["earnings", 1, 2], ["strength12", 2, 2], ["pressure", 1, 2], ["business", 2, 2], ["combined", 2, 2]]);
  assert.equal(await ask("industry/DDD"), null);
});

test("the stocks of a group and of a sector, the best first", async () => {
  const report = await ask<Report>(`reports/${encodeURIComponent("group:Software")}`);
  assert.deepEqual([report.title, report.rows.map((r) => [r.symbol, r.price, r.yearChange]), report.covered, report.asOf], ["Software", [["BBB", 20, 6], ["AAA", 10, 5]], 2, DAY]);
  assert.deepEqual((await ask<Report>("reports/sector:Finance")).rows.map((r) => r.symbol), ["CCC"]);
  await assert.rejects(ask("reports/group:Nope"), missing);
});
