// What the app at home ranks and shows after the bell never goes by closes that it asked for while the day traded.
import assert from "node:assert/strict";
import { beforeEach, test, type TestContext } from "node:test";

process.env.SEC = "0";
const { cached, db } = await import("../src/server/db.ts");
const { catchUp } = await import("../src/server/catch-up.ts");
const { rank, ranks } = await import("../src/server/refresh.ts");
const { stocksOf } = await import("../src/server/measures.ts");
const { PRICE_READING } = await import("../src/server/yahoo.ts");
const { anew, DAYS, DUE, NAMES, past, steps, yahoo } = await import("./made-up-home.ts");

const MIDDAY = 40, NOON = -180, BEFORE = "2026-12-15", LEFT = NAMES.slice(0, 15), WHOLE = NAMES.slice(15);
const at = (t: TestContext, minutes: number) => { t.mock.method(Date, "now", () => past(minutes)); return past(minutes); };
/** The prices in the table of those that had no whole days yet. */
const shown = () => { const stocks = stocksOf(ranks()); return [...new Set(LEFT.map((s) => stocks.value(stocks.symbols.indexOf(s), "price") ?? null))]; };

/** Stopped at midday: some have their days, and of the others the closes are there. */
beforeEach(async () => {
  anew();
  for (const symbol of NAMES) yahoo.set(symbol, yahoo.get(symbol)!.map((b) => ({ ...b, close: 50, high: 70, low: 30 })));
  const save = db.prepare("INSERT INTO prices (symbol, outcome, bars, fetched_at, splits, dividends, reading) VALUES (?, 'ok', ?, ?, '[]', '[]', ?)");
  for (const symbol of NAMES) save.run(symbol, JSON.stringify(yahoo.get(symbol)!.filter((b) => b.time <= (LEFT.includes(symbol) ? BEFORE : "2026-12-22"))), past(NOON), PRICE_READING);
  const closes = JSON.stringify({ days: DAYS, close: DAYS.map((day) => (day === DUE ? MIDDAY : 50)), firstTrade: null, partial: true });
  for (const symbol of LEFT) db.prepare("INSERT INTO closes VALUES (?, ?, ?)").run(symbol, closes, past(NOON));
  await cached("symbols:3", 3_600_000, async () => NAMES.map((symbol) => ({ symbol, name: symbol, exchange: "NYSE" })));
  await cached("history:2:^GSPC", 3_600_000, async () => ({ symbol: "^GSPC", bars: yahoo.get(WHOLE[0]!)!, splits: [], firstTradeDate: null, fetchedAt: "" }));
});

test("an app opened again after the close doesn't show them, and one opened while the day trades does", async (t) => {
  t.mock.method(globalThis, "fetch", async () => { throw new TypeError("fetch failed"); });
  at(t, NOON + 10);
  await rank();
  assert.deepEqual(shown(), [MIDDAY]);
  at(t, 21);
  await rank();
  assert.deepEqual(shown(), [50], "its last stored day");
});

test("with too few left for all closes to come first, none is ranked on the way, nor where it's stopped again", async (t) => {
  t.mock.method(globalThis, "fetch", async () => { throw new TypeError("fetch failed"); });
  const now = at(t, 21), stop = async () => { throw new Error("no connection"); }, ranked: Promise<void>[] = [];
  let onTheWay: unknown[] = [];
  // Those left are asked for by themselves, and fail.
  await catchUp(NAMES, { ...steps, now, whole: stop, month: stop, ready: () => { ranked.push(rank().then(() => { onTheWay = shown(); })); } });
  await Promise.all(ranked);
  assert.deepEqual([ranked.length, onTheWay], [1, [50]]);
  await rank();
  assert.deepEqual(shown(), [50]);
});
