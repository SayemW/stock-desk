import assert from "node:assert/strict";
import test from "node:test";
import { evaluate, quote, type StockAlert } from "../src/shared/alerts.ts";
import { carriedOver } from "../src/web/alert-store.ts";
import { refusal } from "../src/web/alerts.ts";

const alert: StockAlert = { symbol: "ABC", kind: "price", target: 10, above: true };
const bar = { time: "2026-01-02", open: 10, high: 10, low: 10, close: 10, volume: 100 };

test("prices use inclusive comparisons with missing quotes distinct", () => {
  assert.equal(evaluate(alert, quote([])).met, null);
  assert.equal(evaluate(alert, quote([bar])).met, true);
  assert.equal(evaluate({ ...alert, target: 11 }, quote([bar])).met, false);
  assert.equal(evaluate({ ...alert, above: false }, quote([bar])).met, true);
});

test("moving alerts need the entire trailing window including the current session", () => {
  const bars = [...Array(199).fill(bar), { ...bar, close: 20 }];
  assert.deepEqual(quote(bars), { fetchedAt: 0, date: bar.time, price: 20, sma50: 10.2, sma200: 10.05 });
  const moving: StockAlert = { ...alert, kind: "sma50", target: null };
  assert.equal(evaluate(moving, quote(bars.slice(-49))).met, null);
  assert.equal(evaluate(moving, quote(bars)).met, true);
  assert.equal(evaluate({ ...moving, kind: "sma200", above: false }, quote(bars)).met, false);
});

test("an alert is refused without a positive price, or when it is there already", () => {
  assert.equal(refusal([], alert), "");
  assert.match(refusal([], { ...alert, target: NaN }), /positive/);
  assert.match(refusal([alert], { ...alert }), /already/);
  assert.equal(refusal([alert], { ...alert, above: false }), "");
  assert.match(refusal(Array(100).fill(alert), { ...alert, target: 5 }), /more than 100/);
});

test("an alert at a buy point goes on as one at that price", () => {
  const old = { ...alert, kind: "pivot", target: 11 };
  assert.deepEqual(carriedOver(old), { ...alert, target: 11 });
  for (const other of [alert, null]) assert.equal(carriedOver(other), other);
});
