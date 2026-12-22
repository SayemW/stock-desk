import assert from "node:assert/strict";
import { test } from "node:test";
import { makeLive } from "../src/server/live.ts";
import { patient } from "../src/server/patient.ts";
import { outsideStale, readOutside, sideOf, stillOutside } from "../src/shared/outside-hours.ts";
import { outsideText } from "../src/web/header.ts";

const at = (text: string) => Date.parse(text);
/** What Yahoo says: the last close, when that was, and the last trade of all. */
const says = (close: number, closed: string, price: number | null, traded: string) => ({ chart: { result: [{
  meta: { regularMarketPrice: close, regularMarketTime: at(closed) / 1000 },
  timestamp: [at(closed) / 1000, at(traded) / 1000, at(traded) / 1000 + 60],
  indicators: { quote: [{ close: [close, price, null] }] },
}] } });
const CLOSE = "2026-12-22T21:00:00Z"; // Tuesday, 16:00 in New York

test("the hours before the open and after the close, also on a half day", () => {
  const sides = (...times: string[]) => times.map((time) => sideOf(at(time)));
  assert.deepEqual(sides("2026-12-22T08:59:00Z", "2026-12-22T09:00:00Z", "2026-12-22T14:29:00Z", "2026-12-22T14:30:00Z"), [null, "before", "before", null]);
  assert.deepEqual(sides("2026-12-22T20:59:00Z", CLOSE, "2026-12-23T00:59:00Z", "2026-12-23T01:00:00Z"), [null, "after", "after", null]);
  assert.deepEqual(sides("2026-12-24T18:00:00Z", "2026-12-24T22:00:00Z", "2026-12-25T15:00:00Z"), ["after", null, null]);
});

test("the last trade and its time, against the close", () => {
  const now = at("2026-12-22T22:58:00Z");
  assert.deepEqual(readOutside("NVDA", says(134.93, CLOSE, 136.10999, "2026-12-22T22:57:52Z"), now), { symbol: "NVDA", when: "after", price: 136.11, close: 134.93, at: at("2026-12-22T22:57:52Z") });
  assert.equal(readOutside("UG", says(9.06, CLOSE, 9.06, CLOSE), now), null, "nothing traded since the close");
  assert.equal(readOutside("BRK.B", says(584.17, "2026-12-22T21:02:34Z", 584.17, "2026-12-22T21:02:34Z"), now), null, "the closing price, dated late");
  assert.equal(readOutside("X", { chart: {} }, now), null);
});

test("it holds until regular trading is on again, over a night, a weekend and a holiday", () => {
  const tuesday = { when: "after" as const, at: at("2026-12-23T00:59:00Z") }, wednesday = { when: "before" as const, at: at("2026-12-23T13:00:00Z") };
  assert.ok(stillOutside(tuesday, at("2026-12-23T07:00:00Z")));
  assert.ok(stillOutside(tuesday, at("2026-12-23T14:29:00Z")));
  assert.ok(!stillOutside(tuesday, at("2026-12-23T14:30:00Z")));
  assert.ok(!stillOutside(tuesday, at("2026-12-23T21:30:00Z")), "another day has traded since");
  assert.ok(stillOutside(wednesday, at("2026-12-23T14:29:00Z")));
  assert.ok(!stillOutside(wednesday, at("2026-12-23T21:30:00Z")));
  assert.ok(stillOutside({ when: "after", at: at("2026-12-24T19:00:00Z") }, at("2026-12-27T15:00:00Z")), "from Christmas Eve to the Sunday");
});

test("asked for each minute in these hours, and once an hour at night", () => {
  const evening = at("2026-12-22T23:00:00Z"), night = at("2026-12-23T01:00:30Z");
  assert.ok(!outsideStale(evening, evening + 50_000));
  assert.ok(outsideStale(evening, evening + 60_000));
  assert.ok(outsideStale(night - 60_000, night), "the last trades of the evening");
  assert.ok(!outsideStale(night, night + 50 * 60_000));
});

test("the live answer has it only outside regular trading, and one that can't be renewed goes with the open", async (t) => {
  t.mock.method(console, "error", () => {});
  const state = { now: at("2026-12-23T13:00:20Z"), fail: false, urls: [] as string[] };
  const client = patient(async (url) => {
    state.urls.push(url);
    if (state.fail) throw new Error("refused");
    return Response.json(says(100, CLOSE, 103, "2026-12-23T13:00:00Z"));
  }, () => state.now);
  const live = makeLive(client, () => state.now), wanted = { symbols: ["AAPL", "NVDA"], open: "AAPL" };
  assert.deepEqual(await live(wanted), { phase: "closed", quotes: {}, today: null, outside: { symbol: "AAPL", when: "before", price: 103, close: 100, at: at("2026-12-23T13:00:00Z") } });
  assert.equal(state.urls.length, 1, "only the stock on the chart");
  await live({ symbols: [], open: "^GSPC" });
  assert.equal(state.urls.length, 1, "an index has none");
  state.fail = true;
  state.now = at("2026-12-23T14:29:59Z");
  assert.equal((await live(wanted)).outside?.price, 103);
  state.now = at("2026-12-23T14:30:00Z");
  assert.equal((await live(wanted)).outside, undefined);
});

test("what the band says", () => {
  const evening = { symbol: "A", when: "after", price: 136.11, close: 134.93, at: at("2026-12-22T22:57:52Z") } as const;
  assert.deepEqual(outsideText(evening, "2026-12-22"), { when: "After hours, 17:57", price: "136.11", change: "+1.18 (+0.9%)" });
  assert.equal(outsideText(evening, "2026-12-23").when, "After hours, 22 Dec 17:57");
  assert.deepEqual(outsideText({ ...evening, when: "before", price: 134, at: at("2026-12-23T13:05:00Z") }, "2026-12-23"), { when: "Before the open, 08:05", price: "134.00", change: "-0.93 (-0.7%)" });
});
