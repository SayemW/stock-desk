import assert from "node:assert/strict";
import { test } from "node:test";
import { phaseAt, type LiveQuote } from "../src/shared/live.ts";
import { newestOf, PACE, startLive, untilNext } from "../src/web/live.ts";

const at = (time: string) => untilNext(Date.parse(`2026-12-23T${time}Z`));

test("outside trading it asks once a minute, and again right after the opening", () => {
  assert.equal(at("14:10:00"), PACE.quiet);
  // A minute from here would be 46 seconds into the trading day, which opens at 14:30.
  assert.equal(at("14:29:46"), 14_500);
  assert.equal(at("14:29:59.900"), 600);
  assert.equal(at("14:30:00.500"), PACE.quiet);
});

test("an older answer leaves a stock's price as it is, and those of the others count", () => {
  const quote = (price: number, at: number) => ({ price, change: 1, at });
  assert.deepEqual(newestOf({ A: quote(10, 100), B: quote(20, 100) }), { A: quote(10, 100), B: quote(20, 100) });
  assert.deepEqual(newestOf({ A: quote(9, 60), B: quote(21, 120) }), { A: quote(10, 100), B: quote(21, 120) });
  assert.deepEqual(newestOf({ A: quote(9.5, 100) }), { A: quote(9.5, 100) }, "of the same second: the later answer");
  // The close can be dated a second before the last trade that was heard.
  const whole = { ...quote(9.8, 99), whole: { close: 9.8, high: 10, low: 9, volume: 5 } };
  assert.deepEqual([newestOf({ A: whole }), newestOf({ A: quote(9.5, 98) })], [{ A: whole }, { A: whole }]);
});

test("a whole day's volume that the open stock's answer had stays with the rows' answers, but not over another day", () => {
  const evening = Date.parse("2026-12-22T21:00:00Z"), day = (volume: number, at = evening) => ({ VOL: { price: 9, change: 1, at, whole: { close: 9, high: 10, low: 8, volume } } });
  const volume = (quotes: Record<string, LiveQuote>) => newestOf(quotes).VOL!.whole!.volume;
  assert.deepEqual([volume(day(-1)), volume(day(500)), volume(day(-1)), volume(day(600)), volume(day(-1, evening + 86_400_000))], [-1, 500, 500, 600, -1]);
});

test("the page asks right after the opening and often from then on, also where answers take two seconds", async (t) => {
  t.mock.timers.enable({ apis: ["setTimeout", "Date"], now: Date.parse("2026-12-23T14:27:46Z") });
  const asked: string[] = [];
  Object.assign(globalThis, { window: globalThis, localStorage: { getItem: () => null, removeItem() {} }, document: Object.assign(new EventTarget(), { hidden: false }) });
  t.mock.method(globalThis, "fetch", async (address: string, { body }: { body: string }) => {
    // At home, where no files are ready.
    if (address !== "/api/live") return new Response("{}", { status: 404 });
    const { open } = JSON.parse(body) as { open: string | null }, phase = phaseAt(Date.now());
    if (open) asked.push(new Date().toISOString().slice(14, 19));
    await new Promise((done) => setTimeout(done, 2000));
    return Response.json({ phase, quotes: {}, today: null });
  });
  // An answer takes some turns to be read.
  const settle = async () => { for (let turn = 0; turn < 20; turn++) await new Promise(setImmediate); };
  startLive({ open: () => "AAPL", rows: () => [], show: () => {} });
  await settle();
  for (let i = 0; i < 145 * 2; i++) {
    t.mock.timers.tick(500);
    await settle();
  }
  assert.deepEqual(asked, ["27:46", "28:48", "29:50", "30:00", "30:07"]);
});

test("a refused call is tried again soon, and once the calls of the day are used up only once a minute, whatever is opened", async (t) => {
  t.mock.timers.enable({ apis: ["setTimeout", "Date"], now: Date.parse("2026-12-23T15:00:00Z") });
  Object.assign(globalThis, { window: globalThis, localStorage: { getItem: () => null, removeItem() {} }, document: Object.assign(new EventTarget(), { hidden: false }) });
  let asked: number[] = [], retry = "60";
  const began = Date.now(), since = () => (Date.now() - began) / 1000;
  t.mock.method(globalThis, "fetch", async (address: string, { body }: { body: string }) => {
    if (address !== "/api/live") return new Response("{}", { status: 404 });
    if ((JSON.parse(body) as { open: string | null }).open) asked.push(since());
    return Response.json({ error: "Too many" }, { status: 429, headers: { "retry-after": retry } });
  });
  const run = async (seconds: number) => {
    for (let i = 0; i < seconds * 4; i++) {
      for (let turn = 0; turn < 20; turn++) await new Promise(setImmediate);
      t.mock.timers.tick(250);
    }
  };
  const live = startLive({ open: () => "AAPL", rows: () => [], show: () => {} });
  await run(12);
  assert.deepEqual(asked, [0, 1.5, 4.5, 10.5]);
  live.opened();
  await run(3);
  assert.deepEqual(asked.slice(4), [12.25, 13.75], "another stock begins anew");
  asked = [];
  retry = "20000";
  await run(4);
  const first = asked[0]!;
  for (let i = 0; i < 5; i++) { live.opened(); await run(2); }
  await run(60);
  assert.deepEqual(asked, [first, first + 60]);
});

test("while the rows' trades are heard the server is asked about them once a minute, and at once when they end", async (t) => {
  t.mock.timers.enable({ apis: ["setTimeout", "Date"], now: Date.parse("2026-12-23T15:00:00Z") });
  Object.assign(globalThis, { window: globalThis, localStorage: { getItem: () => null, removeItem() {} }, document: Object.assign(new EventTarget(), { hidden: false }) });
  const asked: number[] = [], began = Date.now();
  t.mock.method(globalThis, "fetch", async (address: string, { body }: { body: string }) => {
    if (address !== "/api/live") return new Response("{}", { status: 404 });
    if (!(JSON.parse(body) as { open: string | null }).open) asked.push(Math.round((Date.now() - began) / 1000));
    return Response.json({ phase: "open", quotes: {}, today: null });
  });
  let isHeard = false;
  const live = startLive({ open: () => "", rows: () => ["KO"], show: () => {} });
  const settle = async () => { for (let turn = 0; turn < 20; turn++) await new Promise(setImmediate); };
  await settle();
  const run = async (seconds: number) => {
    for (let i = 0; i < seconds; i++) {
      if (isHeard) live.heard(true);
      t.mock.timers.tick(1000);
      await settle();
    }
    return asked.splice(0);
  };
  assert.deepEqual(await run(45), [0, 20, 40]);
  isHeard = true;
  assert.deepEqual(await run(100), [60, 120]);
  isHeard = false;
  live.heard(false);
  assert.deepEqual(await run(45), [146, 166, 186]);
});
