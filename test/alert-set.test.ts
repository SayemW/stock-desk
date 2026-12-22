import assert from "node:assert/strict";
import { test } from "node:test";
import type { Quote, StockAlert } from "../src/shared/alerts.ts";
import type { AlertStore } from "../src/web/alert-store.ts";
import { put, toCent, towards, unheard } from "../src/web/alert-set.ts";
import { nearest } from "../src/web/near.ts";

const latest: NonNullable<Quote> = { fetchedAt: 0, date: "2026-12-22", price: 100, sma50: 90, sma200: 110 };

function store(all: StockAlert[] = [], known: Quote = latest) {
  const made = { all: () => all, latest: () => known, save: (next: StockAlert[]) => { all = next; return true; } };
  return made as unknown as AlertStore;
}

test("the side an alert waits on follows from the price", () => {
  const above = (kind: StockAlert["kind"], target: number | null) => towards("A", kind, target, latest).above;
  assert.deepEqual([above("price", 101), above("price", 99), above("sma50", null), above("sma200", null)], [true, false, false, true]);
});

test("moved over the price, an alert waits on the other side and counts from now", () => {
  const old: StockAlert = { symbol: "A", kind: "price", target: 105, above: true, since: 1, met: { at: 2, price: 105, level: 105 } }, kept = store([old]);
  assert.equal(put(kept, { symbol: "A", kind: "price", target: 95 }, old), "");
  const [now, ...others] = kept.all();
  assert.deepEqual([now!.above, now!.target, now!.met, others.length], [false, 95, undefined, 0]);
  assert.ok(now!.since! > 1);
});

test("what can't be set is said, and nothing changes", () => {
  const kept = store();
  assert.match(put(kept, { symbol: "A", kind: "price", target: 100 }), /there already/);
  assert.match(put(kept, { symbol: "A", kind: "price", target: NaN }), /positive/);
  assert.match(put(store([], null), { symbol: "A", kind: "price", target: 5 }), /No price/);
  assert.equal(kept.all().length, 0);
  assert.equal(put(kept, { symbol: "A", kind: "price", target: 105 }), "");
  assert.match(put(kept, { symbol: "A", kind: "price", target: 105 }), /already exists/);
});

test("a price is to the cent, and under a dollar to four places", () => {
  assert.deepEqual([389.4967, 0.123456].map(toCent), [389.5, 0.1235]);
});

test("the pointer is on the nearest line within reach", () => {
  assert.deepEqual([nearest([10, null, 14], 13), nearest([10, 14], 25), nearest([], 3)], [2, -1, -1]);
});

test("what keeps the browser from telling is said", () => {
  assert.deepEqual([unheard("granted"), /switched off/.test(unheard("denied")), /aren't allowed yet/.test(unheard("default"))], ["", true, true]);
});
