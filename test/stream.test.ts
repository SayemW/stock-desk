import assert from "node:assert/strict";
import { beforeEach, mock, test } from "node:test";
import type { Outside } from "../src/shared/outside-hours.ts";
import { readTrade, startStream } from "../src/web/stream.ts";
import { message, type Trade } from "./trades.ts";

const NIGHT = Date.parse("2026-12-23T04:27:00Z");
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

class Socket {
  static OPEN = 1;
  static all: Socket[] = [];
  readyState = 0;
  sent: string[] = [];
  onopen = () => {};
  onclose = () => {};
  onmessage: (event: { data: string }) => void = () => {};
  constructor() { Socket.all.push(this); }
  send(text: string) { this.sent.push(text); }
  close() { this.readyState = 3; this.onclose(); }
  opens() { this.readyState = 1; this.onopen(); }
}
const newPage = () => Object.assign(new EventTarget(), { hidden: false });
let page = newPage();
let open = "NVDA", heard: Outside[] = [];
function start(now: number) {
  mock.timers.reset();
  // The connections of the test before listen on their own.
  Object.assign(globalThis, { document: (page = newPage()) });
  mock.timers.enable({ apis: ["setTimeout", "setInterval", "Date"], now });
  return startStream({ open: () => open, heard: (t) => heard.push(t), look: () => {} });
}
Object.assign(globalThis, { WebSocket: Socket, window: globalThis });
beforeEach(() => { Socket.all = []; heard = []; open = "NVDA"; });

test("one connection, which goes along from stock to stock and draws a few times a second at most", () => {
  const other = start(NIGHT), [first] = Socket.all as [Socket];
  first.opens();
  assert.deepEqual(first.sent, ['{"subscribe":["NVDA"]}']);
  for (const price of [133, 134, 135]) first.onmessage({ data: message({ ...trade, price }) });
  assert.equal(heard.length, 0);
  mock.timers.tick(300);
  assert.deepEqual(heard.map((t) => t.price), [135]);
  for (open of ["KO", "BRK.B"]) other();
  mock.timers.tick(250);
  assert.deepEqual(first.sent.slice(1), ['{"unsubscribe":["NVDA"]}', '{"subscribe":["BRK-B"]}']);
  first.onmessage({ data: message(trade) });
  mock.timers.tick(300);
  assert.equal(heard.length, 1, "a late one of the stock before");
  assert.equal(Socket.all.length, 1);
});

test("none in a hidden tab, for no stock, and while regular trading is on", () => {
  start(NIGHT);
  Socket.all[0]!.opens();
  page.hidden = true;
  page.dispatchEvent(new Event("visibilitychange"));
  assert.equal(Socket.all[0]!.readyState, 3);
  mock.timers.tick(600_000);
  assert.equal(Socket.all.length, 1);
  page.hidden = false;
  page.dispatchEvent(new Event("visibilitychange"));
  assert.equal(Socket.all.length, 2);
  open = "";
  mock.timers.tick(30_000);
  assert.equal(Socket.all[1]!.readyState, 3);
  Socket.all = [];
  open = "NVDA";
  start(Date.parse("2026-12-23T14:29:50Z"));
  assert.equal(Socket.all.length, 1);
  mock.timers.tick(30_000);
  assert.equal(Socket.all[0]!.readyState, 3, "trading has begun");
  mock.timers.tick(600_000);
  assert.equal(Socket.all.length, 1);
});

test("where it breaks off it's tried again after longer and longer waits, and soon after a good while", () => {
  start(NIGHT);
  const waits: number[] = [];
  for (let i = 1; i < 10; i++) {
    Socket.all.at(-1)!.close();
    let waited = 0;
    while (Socket.all.length === i) { mock.timers.tick(1000); waited++; }
    waits.push(waited);
  }
  assert.deepEqual(waits, [2, 4, 8, 16, 32, 64, 128, 256, 300]);
  Socket.all.at(-1)!.opens();
  mock.timers.tick(61_000);
  Socket.all.at(-1)!.close();
  mock.timers.tick(2000);
  assert.equal(Socket.all.length, 11);
});
