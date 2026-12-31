import assert from "node:assert/strict";
import { test } from "node:test";
import { basisOf, newShares } from "../src/shared/later-splits.ts";
import { shortFigures } from "../src/shared/older-figures.ts";
import type { Bar, Split } from "../src/shared/types.ts";

const { allCompanies, olderFigures, storedCompany } = await import("../src/server/companies.ts");
const { download } = await import("../src/server/bulk.ts");
const { db } = await import("../src/server/db.ts");

const TEN = { date: "2026-12-23", ratio: 10 };
const filed = (announced: string, splits: Split[]) => `8 0001045810-26-000001 ${announced} ${JSON.stringify(splits)}`;
const since = (from: string, splits: Split[], asOf = "2026-12-22") => newShares(basisOf(from)!, asOf, splits);

test("only a split from after the figures were worked out counts", () => {
  const old = { date: "2024-06-10", ratio: 10 };
  assert.equal(since(filed("2026-11-18", [old]), [old]), 1);
  assert.equal(since(filed("2026-11-18", [old]), [old, TEN]), 10);
  assert.equal(since(`${filed("2026-11-18", [])} and older ones`, [TEN]), 10);
  assert.equal(since(filed("", []), [{ date: "2026-12-18", ratio: 0.1 }]), 0.1, "heard of some days late, and a company without results");
  assert.equal(since(filed("2026-11-18", [{ date: "2026-12-18", ratio: 10 }]), [TEN]), 1, "the same one, listed some days off");
  assert.equal(since(filed("2026-12-23", []), [TEN]), 1, "the results may be on the new shares");
  assert.equal(since(filed("", [{ date: "2026-11-19", ratio: 0.25 }]), [{ date: "2026-08-21", ratio: 0.1 }]), 1, "an old one that was left out then");
  assert.equal(since(filed("", []), [{ date: "2026-03-06", ratio: 0.04 }]), 1);
  assert.equal(basisOf("null"), null);
});

const period = (end: string, eps: number | null) => ({ start: "", end, eps, sales: 1000, epsChange: 25, salesChange: 5, margin: 10, epsDerived: false, salesDerived: false, announced: null });
const bar: Bar = { time: "2026-12-23", open: 10, high: 10, low: 10, close: 10, volume: 1 };

test("earnings and share counts are put on today's shares, and what is in dollars or percent stays", async () => {
  const sums = { end: "2026-09-30", now: 4, then: 2, years: 3 };
  const company = {
    symbol: "AAA", sic: "", industry: "", quarters: [period("2026-06-30", null), period("2026-09-30", 1.255)], years: [period("2025-12-31", 3)],
    trailing: { eps: sums, sales: sums }, trailing5: { eps: null, sales: sums }, annual: {}, shares: 80e4, counts: [{ from: "2026-10-30", shares: 80e4 }],
  };
  const older = shortFigures({ quarters: [period("2024-06-30", 0.5)], years: [] });
  const put = db.prepare("INSERT INTO companies (symbol, outcome, filed, data, checked_at, older) VALUES (?, 'ok', ?, ?, ?, ?)");
  for (const symbol of ["AAA", "BBB"]) put.run(symbol, filed("2026-10-30", []), JSON.stringify({ ...company, symbol }), Date.parse("2026-12-22T23:00:00Z"), JSON.stringify(older));
  assert.equal(storedCompany("AAA", undefined, [TEN])!.quarters[1]!.eps, 0.1255, "by the prices it is shown with, before those of all stocks are there");
  await download(["AAA", "BBB"], async (symbol) => ({ symbol, bars: [bar], splits: symbol === "AAA" ? [TEN] : [], firstTradeDate: null, fetchedAt: "" }));
  const [split, other] = [...allCompanies(["AAA", "BBB"])];
  assert.deepEqual(split!.quarters.map(({ eps, epsChange, sales }) => [eps, epsChange, sales]), [[null, 25, 1000], [0.1255, 25, 1000]]);
  assert.deepEqual([split!.years[0]!.eps, split!.trailing!.eps!.now, split!.trailing!.eps!.then, split!.trailing!.sales!.now, split!.trailing5!.eps], [0.3, 0.4, 0.2, 4, null]);
  assert.deepEqual([split!.shares, split!.counts], [800e4, [{ from: "2026-10-30", shares: 800e4 }]]);
  assert.deepEqual([olderFigures("AAA")!.quarters.eps, olderFigures("BBB")!.quarters.eps], [[0.05], [0.5]]);
  assert.deepEqual([other!.quarters[1]!.eps, other!.shares], [1.255, 80e4]);
  assert.equal(storedCompany("AAA", "2026-12-01")!.shares, 800e4, "also on a past day, as the prices are");
});
