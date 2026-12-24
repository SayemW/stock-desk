import assert from "node:assert/strict";
import { test } from "node:test";
import { checkSent } from "../src/server/alert-check.ts";
import { knownFrom } from "../src/shared/alert-check.ts";
import type { CheckAnswer, StockAlert } from "../src/shared/alerts.ts";
import type { Bar } from "../src/shared/types.ts";
import { makeChecker, untilCheck, type Shelf } from "../src/web/alert-checker.ts";
import { trouble } from "../src/web/alerts.ts";
import { reachedText } from "../src/web/notify.ts";

const clock = (time: string, day = "2026-12-22") => Date.parse(`${day}T${time}:00-05:00`);
const alert = (more: Partial<StockAlert> = {}): StockAlert => ({ symbol: "A", kind: "price", above: true, target: 110, since: clock("11:00"), ...more });
const MET = { at: clock("12:11"), price: 111, level: 110 };

/** A page with these alerts, and a server that answers what the test says. */
function page(alerts: StockAlert[], answer: () => CheckAnswer | null) {
  const state = { now: clock("12:30"), kept: alerts, writes: 0, asked: [] as StockAlert[][], during: () => {}, checking: { page: true } as ReturnType<Shelf["checking"]> };
  let held = alerts;
  const keep = (next: StockAlert[]) => { held = state.kept = next; state.writes++; };
  const checker = makeChecker({ read: () => state.kept, all: () => held, hold: (next) => { held = next; }, keep, changed: () => {}, checking: () => state.checking }, async (sent) => {
    state.asked.push(sent);
    state.during();
    const said = answer();
    if (!said) throw new Error("down");
    return said;
  }, () => state.now);
  return { state, checker, keep };
}
const all = (): CheckAnswer => ({ met: [{ alert: 0, ...MET }], failed: [], unknown: [] });
const none = (): CheckAnswer => ({ met: [], failed: [], unknown: [] });

test("a met alert is told once, kept as met, and not asked for again", async () => {
  const { state, checker } = page([alert(), alert({ symbol: "B" })], all);
  assert.deepEqual((await checker.check()).map((a) => [a.symbol, a.met]), [["A", MET]]);
  assert.deepEqual(state.kept.map((a) => a.met), [MET, undefined]);
  state.now += 60_000;
  await checker.check();
  assert.deepEqual(state.asked[1]!.map((a) => a.symbol), ["B"]);
});

test("one removed while the answer was on its way isn't told and doesn't come back", async () => {
  const { state, checker, keep } = page([alert()], all);
  state.during = () => keep([]);
  assert.deepEqual(await checker.check(), []);
  assert.deepEqual(state.kept, []);
});

test("an alert from before this was kept counts from the first check on", async () => {
  const { state, checker } = page([alert({ since: undefined })], none);
  await checker.check();
  assert.ok(state.kept[0]!.since! > 0);
  assert.equal(state.writes, 1);
});

test("nothing is asked while the market is closed, and in the evening once", async () => {
  const { state, checker } = page([alert()], none);
  for (const now of [clock("08:00"), clock("12:00", "2026-12-25")]) { state.now = now; await checker.check(); }
  assert.equal(state.asked.length, 0);
  for (const now of [clock("17:00"), clock("17:01")]) { state.now = now; await checker.check(); }
  assert.equal(state.asked.length, 1);
});

test("since when checks have failed is known, until one goes through", async () => {
  let up = true;
  const { state, checker } = page([alert()], () => (up ? none() : null)), start = state.now;
  await checker.check();
  assert.equal(checker.unchecked(), null);
  up = false;
  for (const minutes of [1, 2, 4]) { state.now = start + minutes * 60_000; await checker.check(); }
  assert.equal(checker.unchecked(), start);
  assert.deepEqual(trouble(start, "granted", start + 60_000), []);
  assert.match(trouble(start, "granted", state.now)[0]!, /since 12:30 in New York/);
  up = true;
  await checker.check();
  assert.equal(checker.unchecked(), null);
});

test("where the server checks by itself, the page asks for nothing and says what it hears", async () => {
  const { state, checker } = page([alert()], () => null);
  for (const checking of [undefined, { page: false, unchecked: null }] as const) {
    state.checking = checking;
    await checker.check();
    assert.equal(checker.unchecked(), null);
  }
  state.checking = { page: false, unchecked: clock("12:20") };
  assert.equal(checker.unchecked(), clock("12:20"));
  assert.deepEqual([state.asked, state.writes], [[], 0]);
});

test("a refused permission is said plainly", () => {
  assert.match(trouble(null, "denied", 0)[0]!, /switched off/);
  assert.deepEqual(trouble(null, "default", 0), []);
});

test("the notification has symbol, level, price and time", () => {
  assert.deepEqual(reachedText(alert({ met: MET })), { title: "A reached 110.00", body: "111.00 at 12:11 in New York" });
  assert.equal(reachedText(alert()), null);
});

test("the days before today: today's own bar isn't among them", () => {
  const bars = Array.from({ length: 60 }, (_, i): Bar => ({ time: new Date(Date.UTC(2026, 9, 24 + i)).toISOString().slice(0, 10), open: i, high: i, low: i, close: i, volume: 1 }));
  const known = knownFrom(bars, [], "2026-12-22")!;
  assert.deepEqual([known.day, known.close, known.mean49, known.mean199], ["2026-12-21", 58, 34, null]);
  assert.equal(knownFrom([], [], "2026-12-22"), null);
});

test("the server refuses what isn't a list of alerts", async () => {
  for (const alerts of [null, "x", [{ ...alert(), symbol: "a&b" }], [{ ...alert(), kind: "pivot" }], [{ ...alert(), target: null }], Array(101).fill(alert())]) {
    await assert.rejects(checkSent({ alerts }), /at most 100/);
  }
});

test("an alert on an industry group doesn't keep the others from being checked", async () => {
  const group = alert({ symbol: "^G-CONSUMER-ELECTRONICS-AND-APPLIANCES" });
  await assert.rejects(checkSent({ alerts: [alert(), group].map(({ symbol, kind, above, target, since }) => ({ symbol, kind, above, target, since })) }), /at most/);
  const { state, checker } = page([group, alert()], all);
  assert.deepEqual((await checker.check()).map((a) => a.symbol), ["A"]);
  assert.deepEqual(state.asked[0]!.map((a) => a.symbol), ["A"]);
});

test("the page checks once a minute, 20 seconds after one has ended, and never twice for the same", () => {
  const at = (seconds: number) => untilCheck(Date.UTC(2026, 11, 23, 18, 0) + seconds * 1000) / 1000;
  assert.deepEqual([0, 4, 20, 20.2, 50].map(at), [20, 16, 60, 59.8, 30]);
  assert.equal(at(19.998), 60.002, "a timer that came early");
});
