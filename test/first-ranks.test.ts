import assert from "node:assert/strict";
import { test } from "node:test";
import { measuresBuilder } from "../src/server/measures.ts";
// Makes the table that the measures read.
import "../src/server/owners.ts";
import type { Bar, Company, Period } from "../src/shared/types.ts";

const day = (from: number, i: number) => new Date(from - i * 86_400_000).toISOString().slice(0, 10);
const bars: Bar[] = Array.from({ length: 30 }, (_, i) => ({ time: day(Date.now(), 30 - i), open: 10, high: 11, low: 9, close: 10, volume: 1000 }));

/** Twelve quarters whose earnings stray more, the larger `stray` is. */
const company = (symbol: string, stray: number) => ({
  symbol, name: symbol, sic: "7372", industry: "", currency: null, shares: 1000, years: [],
  quarters: Array.from({ length: 12 }, (_, i): Period => ({
    start: "", end: day(Date.now(), 30 + 91 * (11 - i)), eps: 1 + i / 10 + (i % 4 === 0 ? stray * (i % 8 ? 1 : -1) : 0), sales: 10,
    epsChange: null, salesChange: null, epsDerived: false, salesDerived: false, announced: null,
  })),
}) as unknown as Company;

const names = Array.from({ length: 600 }, (_, i) => `S${i}`);
const infos = names.map((symbol) => ({ symbol, name: symbol, exchange: "" }));
const companies = new Map(names.map((symbol, i) => [symbol, company(symbol, i / 1000)]));

function measured(some: readonly string[], whole?: { prices: boolean; companies: boolean }) {
  const builder = measuresBuilder(infos, companies, [], undefined, whole);
  for (const symbol of some) builder.add(symbol, bars);
  return builder.result();
}
const rated = (result: ReturnType<typeof measured>, symbol: string) => result.stocks.get(symbol)!.values.steadiness;

test("during the first download Earnings Stability is the same as once all prices are there", () => {
  const all = measured(names), few = names.slice(0, 50), part = measured(few, { prices: false, companies: true });
  assert.deepEqual(few.map((s) => rated(part, s)), few.map((s) => rated(all, s)));
  assert.ok(new Set(few.map((s) => rated(all, s))).size > 1, "they differ, or it would show nothing");
  assert.equal(part.steadiness.get("S599"), rated(all, "S599"), "also of a stock whose prices haven't come yet");
});

test("what goes by the market is left empty until nearly all prices are there, and a rank until all figures are", () => {
  const all = measured(names), part = measured(names.slice(0, 550), { prices: false, companies: false });
  assert.equal(typeof all.stocks.get("S1")!.values.peVsMarket, "number");
  assert.deepEqual([part.marketMultiple, part.stocks.get("S1")!.values.peVsMarket], [{ shown: null, official: null }, null]);
  assert.equal(rated(part, "S1"), null);
});
