import assert from "node:assert/strict";
import { beforeEach, mock, test } from "node:test";
import type { Outside } from "../src/shared/outside-hours.ts";
import type { Trade as Regular } from "../src/shared/trades.ts";
import { readMessage } from "../src/web/stream-message.ts";
import { regularOf, startStream, tradeOf } from "../src/web/stream.ts";
import { message, type Trade } from "./trades.ts";

const NIGHT = Date.parse("2026-12-23T04:27:00Z");
const readTrade = (symbol: string, data: string) => tradeOf(symbol, readMessage(data));
const trade: Trade = { name: "NVDA", price: 133.45, change: -1.5, at: NIGHT, hours: 4 };

test("a trade is read with its price, the close it's compared with and its time", () => {
  assert.deepEqual(readTrade("NVDA", message(trade)), { symbol: "NVDA", when: "night", price: 133.45, close: 134.95, at: NIGHT });
  assert.equal(readTrade("BRK.B", message({ ...trade, name: "BRK-B" }))?.symbol, "BRK.B");
  assert.equal(readTrade("NVDA", message({ ...trade, at: Date.parse("2026-12-23T13:00:00Z"), hours: 0 }))?.when, "before");
});

test("nothing comes of another stock's, one of regular trading, or what can't be read", () => {
  assert.equal(readTrade("TSLA", message(trade)), null);
  assert.equal(readTrade("NVDA", message({ ...trade, at: Date.parse("2026-12-22T21:00:02Z"), hours: 1 })), null, "the closing price, dated after the close");
  assert.equal(readTrade("NVDA", message({ ...trade, at: Date.parse("2026-12-22T20:00:00Z") })), null);
  assert.equal(readTrade("NVDA", message({ ...trade, price: 0 })), null);
  for (const text of ["", "{}", '{"message":"zz"}', '{"message":"////"}', "[]"]) assert.equal(readTrade("NVDA", text), null, text);
});

test("a latest price that's dated by the day alone is no trade", () => {
  const latest: Trade = { ...trade, change: 0, at: Date.parse("2026-12-23T00:00:00Z") };
  assert.equal(readTrade("NVDA", message(latest)), null);
  assert.equal(readTrade("NVDA", message({ ...latest, at: latest.at + 1000 }))?.when, "after");
});

test("the word of the frame is looked at before it's shown", () => {
  const said = { name: "NVDA", price: 10, close: 9, at: NIGHT, isRegular: false };
  assert.ok(tradeOf("NVDA", said));
  for (const odd of [null, 5, "open?", {}, { ...said, price: "10" }, { ...said, close: null }, { ...said, at: NaN }, { ...said, isRegular: undefined }]) assert.equal(tradeOf("NVDA", odd), null, JSON.stringify(odd));
});

/** Stands in for the hidden frame: `says` is what its script tells the page. */
class Frame {
  static all: Frame[] = [];
  attributes: Record<string, string> = {};
  isThere = false;
  sent: unknown[] = [];
  contentWindow = { postMessage: (what: unknown) => { this.sent.push(what); } };
  setAttribute(name: string, value: string) { this.attributes[name] = value; }
  remove() { this.isThere = false; }
  says(data: unknown, source: unknown = this.contentWindow) { view.dispatchEvent(Object.assign(new Event("message"), { data, source })); }
}
const newPage = () => Object.assign(new EventTarget(), {
  hidden: false,
  createElement: () => { const made = new Frame(); Frame.all.push(made); return made; },
  body: { append: (frame: Frame) => { frame.isThere = true; } },
});
let page = newPage(), view = new EventTarget();
let open = "NVDA", rows: string[] = [], heard: Outside[] = [], traded: Regular[] = [], ended = 0;
function start(now: number) {
  mock.timers.reset();
  mock.timers.enable({ apis: ["setTimeout", "setInterval", "Date"], now });
  // The connections of the test before listen on their own.
  view = Object.assign(new EventTarget(), { setTimeout: globalThis.setTimeout });
  Object.assign(globalThis, { document: (page = newPage()), window: view });
  return startStream({ open: () => open, rows: () => rows, ended: () => { ended++; }, heard: (t) => heard.push(t), traded: (t) => traded.push(t), look: () => {} });
}
const show = (isShown: boolean) => { page.hidden = !isShown; page.dispatchEvent(new Event("visibilitychange")); };
beforeEach(() => { Frame.all = []; heard = []; traded = []; open = "NVDA"; rows = []; ended = 0; });

test("one connection, which goes along from stock to stock and draws a few times a second at most", () => {
  const other = start(NIGHT), [first] = Frame.all as [Frame];
  assert.deepEqual(first.attributes, { sandbox: "allow-scripts", credentialless: "" });
  first.says("open");
  assert.deepEqual(first.sent, [{ leave: [], follow: ["NVDA"] }]);
  for (const price of [133, 134, 135]) first.says(readMessage(message({ ...trade, price })));
  assert.equal(heard.length, 0);
  mock.timers.tick(300);
  assert.deepEqual(heard.map((t) => t.price), [135]);
  for (open of ["KO", "BRK.B"]) other.opened();
  mock.timers.tick(250);
  assert.deepEqual(first.sent.slice(1), [{ leave: ["NVDA"], follow: ["BRK-B"] }]);
  first.says(readMessage(message(trade)));
  first.says(readMessage(message({ ...trade, name: "BRK-B" })), {});
  mock.timers.tick(300);
  assert.equal(heard.length, 1, "a late one of the stock before, and one from elsewhere");
  assert.equal(Frame.all.length, 1);
});

test("none in a hidden tab, for no stock, and on a day without trading", () => {
  start(NIGHT);
  Frame.all[0]!.says("open");
  show(false);
  assert.ok(!Frame.all[0]!.isThere);
  mock.timers.tick(600_000);
  assert.equal(Frame.all.length, 1);
  show(true);
  assert.equal(Frame.all.length, 2);
  open = "";
  mock.timers.tick(30_000);
  assert.ok(!Frame.all[1]!.isThere);
  Frame.all = [];
  open = "NVDA";
  // The evening before a holiday, after an early close.
  start(Date.parse("2026-12-24T21:59:50Z"));
  Frame.all[0]!.says("open");
  mock.timers.tick(9_999);
  assert.ok(Frame.all[0]!.isThere);
  mock.timers.tick(1);
  assert.ok(!Frame.all[0]!.isThere, "it ends with that second");
  Frame.all = [];
  start(Date.parse("2026-12-25T15:00:00Z"));
  mock.timers.tick(600_000);
  assert.equal(Frame.all.length, 0);
});

test("it stays connected from before the open through the day, where each trade is handed on", () => {
  start(Date.parse("2026-12-23T14:29:50Z"));
  const [frame] = Frame.all as [Frame], at = Date.parse("2026-12-23T14:30:20Z");
  frame.says("open");
  mock.timers.tick(30_000);
  for (const price of [133, 134]) frame.says(readMessage(message({ ...trade, price, at, hours: 1 })));
  assert.deepEqual(traded.map((t) => t.price), [133, 134]);
  assert.deepEqual([heard, Frame.all.length, frame.isThere], [[], 1, true]);
});

test("a trade of regular hours is one of today's, the closing auction too", () => {
  const read = (at: string, now = at, more: Partial<Trade> = {}) => regularOf("NVDA", readMessage(message({ ...trade, at: Date.parse(at), hours: 1, ...more })), Date.parse(now));
  assert.deepEqual(read("2026-12-23T15:00:00Z"), { symbol: "NVDA", price: 133.45, at: Date.parse("2026-12-23T15:00:00Z"), day: "2026-12-23", before: 134.95 });
  assert.ok(read("2026-12-23T21:00:02Z"));
  assert.equal(read("2026-12-23T21:15:00Z"), null);
  assert.equal(read("2026-12-22T20:59:00Z", "2026-12-23T15:00:00Z"), null, "the evening before");
  assert.equal(read("2026-12-23T15:05:00Z", "2026-12-23T15:00:00Z"), null, "from the future");
  assert.equal(read("2026-12-23T15:00:00Z", undefined, { hours: 0 }), null);
  assert.equal(read("2026-12-23T15:00:00Z", undefined, { price: 0 }), null);
  assert.equal(read("2026-12-23T15:00:00Z", undefined, { name: "KO" }), null);
});

test("the rows in view are followed in regular hours, by what differs once they've come to rest", () => {
  rows = ["NVDA", "KO", "BRK.B"];
  const { scrolled } = start(Date.parse("2026-12-23T14:29:50Z")), [frame] = Frame.all as [Frame], at = Date.parse("2026-12-23T14:30:20Z");
  frame.says("open");
  assert.deepEqual(frame.sent, [{ leave: [], follow: ["NVDA"] }], "before the open the table stands still");
  mock.timers.tick(30_000);
  assert.deepEqual(frame.sent.splice(0).slice(1), [{ leave: [], follow: ["KO", "BRK-B"] }]);
  frame.says(readMessage(message({ ...trade, name: "BRK-B", at, hours: 1 })));
  frame.says(readMessage(message({ ...trade, name: "AAPL", at, hours: 1 })));
  assert.deepEqual(traded.map((t) => t.symbol), ["BRK.B"]);
  for (rows of [["KO", "BRK.B", "PG"], ["BRK.B", "PG", "WMT"]]) { scrolled(); mock.timers.tick(500); }
  assert.deepEqual(frame.sent, []);
  mock.timers.tick(100);
  assert.deepEqual(frame.sent.splice(0), [{ leave: ["KO"], follow: ["PG", "WMT"] }]);
  scrolled();
  mock.timers.tick(600);
  assert.deepEqual(frame.sent, [], "the same rows");
  rows = Array.from({ length: 80 }, (_, i) => `T${i}`);
  scrolled();
  mock.timers.tick(600);
  assert.equal((frame.sent[0] as { follow: string[] }).follow.length, 59, "sixty with the open one");
});

test("after a break all are followed anew, and the page hears of its end once", () => {
  rows = ["KO"];
  start(Date.parse("2026-12-23T15:00:00Z"));
  Frame.all[0]!.says("open");
  Frame.all[0]!.says("closed");
  mock.timers.tick(2000);
  Frame.all[1]!.says("closed");
  mock.timers.tick(4000);
  Frame.all[2]!.says("open");
  assert.deepEqual([ended, Frame.all[2]!.sent], [1, [{ leave: [], follow: ["NVDA", "KO"] }]]);
});

test("where it breaks off it's tried again after longer and longer waits, and soon after a good while", () => {
  start(NIGHT);
  const waits: number[] = [];
  for (let i = 1; i < 10; i++) {
    Frame.all.at(-1)!.says("closed");
    let waited = 0;
    while (Frame.all.length === i) { mock.timers.tick(1000); waited++; }
    waits.push(waited);
  }
  assert.deepEqual(waits, [2, 4, 8, 16, 32, 64, 128, 256, 300]);
  assert.equal(Frame.all.filter((f) => f.isThere).length, 1);
  Frame.all.at(-1)!.says("open");
  mock.timers.tick(61_000);
  Frame.all.at(-1)!.says("closed");
  mock.timers.tick(2000);
  assert.equal(Frame.all.length, 11);
});

test("a frame that never says a word is given up, and looking away and back doesn't shorten a wait", () => {
  start(NIGHT);
  mock.timers.tick(20_000);
  assert.ok(!Frame.all[0]!.isThere);
  mock.timers.tick(1000);
  show(false);
  show(true);
  assert.equal(Frame.all.length, 1);
  mock.timers.tick(999);
  assert.equal(Frame.all.length, 1);
  mock.timers.tick(1);
  assert.equal(Frame.all.length, 2);
});
