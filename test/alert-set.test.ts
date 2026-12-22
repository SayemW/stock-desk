import assert from "node:assert/strict";
import { test } from "node:test";
import type { Quote, StockAlert } from "../src/shared/alerts.ts";
import type { AlertStore } from "../src/web/alert-store.ts";
import { put, putAll, reasons, toCent, towards, unheard, without } from "../src/web/alert-set.ts";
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

test("an alert is found by what it is, as each check brings new copies", () => {
  const old: StockAlert = { symbol: "A", kind: "price", above: true, target: 150, since: 1 }, met = { ...old, since: 2, met: { at: 3, price: 151, level: 150 } };
  const kept = store([{ ...old }, { ...met }]);
  assert.equal(put(kept, { ...old, target: 160 }, old), "");
  assert.deepEqual(kept.all().map((a) => a.target), [150, 160]);
  assert.deepEqual(without(kept.all(), { ...met }).map((a) => a.target), [160]);
});

test("each reason is said once, with for how many", () => {
  assert.deepEqual(reasons(["full", "full", "A is there"]), ["2 not set: full", "A is there"]);
  assert.deepEqual(reasons(["a", "b", "c", "d", "e", "f", "g"]).slice(4), ["e", "And 2 more."]);
});

test("on many stocks an alert is stored in one go, and what couldn't be set is said", async () => {
  const kept = store([{ symbol: "OLD", kind: "price", above: true, target: 150, since: 1 }]), { save } = kept, asked: number[] = [];
  let saves = 0, known: Record<string, Quote> | null = { A: latest, B: { ...latest, price: 80 }, YOUNG: { ...latest, sma50: null } };
  kept.save = (next) => { saves++; return save(next); };
  kept.look = async (symbols) => { asked.push(symbols.length); return known ?? Object.fromEntries(symbols.map((s) => [s, latest])); };
  const fifty = { kind: "sma50", target: null } as const;
  const { set, refused } = await putAll(kept, ["A", "B", "YOUNG", "GONE"], fifty);
  assert.deepEqual([set.map((a) => [a.symbol, a.above]), saves], [[["A", false], ["B", true]], 1]);
  assert.ok(refused.length === 2 && /YOUNG has no 50-day average/.test(refused[0]!) && /No price of GONE/.test(refused[1]!));
  assert.deepEqual(set.reduce(without, kept.all() as readonly StockAlert[]).map((a) => a.symbol), ["OLD"]);
  // Only as many prices are asked for as there is room, and none for what is there already.
  known = null;
  const all = await putAll(kept, ["A", "B", ...Array.from({ length: 300 }, (_, i) => `S${i}`)], fifty);
  assert.deepEqual([all.set.length, kept.all().length, reasons(all.refused)], [97, 100, ["2 not set: This alert already exists.", "203 not set: Remove an alert before adding more than 100."]]);
  await putAll(kept, ["NEW"], fifty);
  assert.deepEqual(asked, [4, 97]);
  save([]);
  kept.save = () => false;
  assert.deepEqual(await putAll(kept, ["A"], fifty), { set: [], refused: ["Could not save alerts in this browser."] });
});
