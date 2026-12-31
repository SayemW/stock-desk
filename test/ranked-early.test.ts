// What the app at home ranks and shows after the bell never goes by prices that it asked for before the closing auction was in.
import assert from "node:assert/strict";
import { beforeEach, test, type TestContext } from "node:test";

process.env.SEC = "0";
const { cached, db } = await import("../src/server/db.ts");
const { catchUp, lacking, takeMissing } = await import("../src/server/catch-up.ts");
const { barsOf, download, saveBars } = await import("../src/server/bulk.ts");
const { rank, ranks, waitForCounts } = await import("../src/server/refresh.ts");
const { stocksOf } = await import("../src/server/measures.ts");
const { alertQuotes } = await import("../src/server/alerts.ts");
const { noteUntraded } = await import("../src/server/untraded.ts");
waitForCounts();
const { PRICE_READING } = await import("../src/server/yahoo.ts");
const { anew, atNight, DAYS, DUE, NAMES, past, steps, store, yahoo } = await import("./made-up-home.ts");

const MIDDAY = 40, NOON = -180, BEFORE = "2026-12-15", LEFT = NAMES.slice(0, 15), WHOLE = NAMES.slice(15);
const at = (t: TestContext, minutes: number) => { t.mock.method(Date, "now", () => past(minutes)); return past(minutes); };
/** The prices in the table of those that had no whole days yet. */
const shown = () => { const stocks = stocksOf(ranks()); return [...new Set(LEFT.map((s) => stocks.value(stocks.symbols.indexOf(s), "price") ?? null))]; };

/** Stopped at midday: some have their days, and of the others the closes are there. */
beforeEach(async () => {
  anew();
  // Nobody lacks anything from the test before.
  await takeMissing([]);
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

/** All were fetched whole so long after the bell, at the price of then. */
function storedAt(t: TestContext, minutes: number) {
  db.exec("DELETE FROM closes");
  at(t, minutes);
  for (const symbol of NAMES) saveBars(symbol, yahoo.get(symbol)!.map((b) => (b.time === DUE ? { ...b, close: MIDDAY, ...(minutes < 0 && { partial: true }) } : b)));
}
const table = (symbol: string) => { const stocks = stocksOf(ranks()), i = stocks.symbols.indexOf(symbol); return [stocks.value(i, "priceDay"), stocks.value(i, "price"), stocks.value(i, "partial")]; };
const ratedBy = () => ranks().prices?.date ?? null, YESTERDAY = "2026-12-22";

for (const [when, minutes] of [["at midday", NOON], ["between the bell and the closing auction", 5]] as const) {
  test(`a whole day fetched ${when} is held back from the first round on, and all are ranked by the day before`, async (t) => {
    t.mock.method(globalThis, "fetch", async () => { throw new TypeError("fetch failed"); });
    storedAt(t, minutes);
    at(t, 19);
    await rank();
    assert.deepEqual([table("C20"), ratedBy()], [[DUE, MIDDAY, true], DUE], "until then it's what there is, and marked as still trading");
    const now = at(t, 21);
    await rank();
    assert.deepEqual([table("C20"), ratedBy()], [[YESTERDAY, 50, false], YESTERDAY]);
    // Refused after half of them, and then all the way.
    let left = 1;
    const refuse = async (url: string) => { if (!left--) throw new Error("refused"); return steps.client(url); };
    await assert.rejects(catchUp(NAMES, { ...steps, now, client: refuse }), /refused/);
    await rank();
    assert.deepEqual([table("C0"), table("C39"), ratedBy()], [[DUE, 50, false], [YESTERDAY, 50, false], YESTERDAY], "the renewed ones show the new day, and nobody is ranked by it yet");
    assert.equal(barsOf("C39").at(-1)!.close, MIDDAY, "it stays in the store");
    await catchUp(NAMES, { ...steps, now });
    await rank();
    assert.deepEqual([table("C39"), ratedBy(), lacking()], [[DUE, 50, false], DUE, 0]);
  });
}

test("the ordinary evening: refused halfway, all are ranked by the day before until enough have the new one", async (t) => {
  t.mock.method(globalThis, "fetch", async () => { throw new TypeError("fetch failed"); });
  store(YESTERDAY);
  const now = at(t, 21);
  let left = 1;
  await assert.rejects(catchUp(NAMES, { ...steps, now, client: async (url: string) => { if (!left--) throw new Error("refused"); return steps.client(url); } }), /refused/);
  await rank();
  assert.equal(ratedBy(), YESTERDAY);
  // One that didn't trade isn't waited for.
  await catchUp(NAMES, { ...steps, ...atNight(["C39"]), now });
  await rank();
  assert.deepEqual([ratedBy(), table("C39")[0]], [DUE, YESTERDAY]);
});

test("one that didn't trade the day before doesn't push the ratings back by two days", async (t) => {
  t.mock.method(globalThis, "fetch", async () => { throw new TypeError("fetch failed"); });
  store(YESTERDAY);
  saveBars("C39", barsOf("C39").slice(0, -1));
  noteUntraded("C39", YESTERDAY, past(-22 * 60));
  const now = at(t, 21);
  for (const answers of [0, 1]) {
    let left = answers;
    await assert.rejects(catchUp(NAMES, { ...steps, now, client: async (url: string) => { if (!left--) throw new Error("refused"); return steps.client(url); } }), /refused/);
    await rank();
    assert.equal(ratedBy(), YESTERDAY, `refused after ${answers} answers`);
  }
});

test("the list of alerts goes by the day before, too", (t) => {
  storedAt(t, NOON);
  const day = () => { const found = alertQuotes(["C20"]).C20!; return [found.date, found.price]; };
  at(t, 19);
  assert.deepEqual(day(), [DUE, MIDDAY]);
  at(t, 21);
  assert.deepEqual(day(), [YESTERDAY, 50]);
});

for (const [when, minutes] of [["at midday", NOON], ["between the bell and the closing auction", 5]] as const) {
  test(`one fetched ${when} doesn't come back where its stock is asked for by itself and that fails`, async (t) => {
    t.mock.method(globalThis, "fetch", async () => { throw new TypeError("fetch failed"); });
    storedAt(t, minutes);
    at(t, 21);
    await download(["C20"], async () => { throw new Error("no answer"); }, { since: Infinity });
    await rank();
    assert.deepEqual([table("C20"), barsOf("C20").at(-1)!.close], [[YESTERDAY, 50, false], MIDDAY]);
  });
}

test("while the day trades, and from after the closing auction, a last day stays as it is", async (t) => {
  t.mock.method(globalThis, "fetch", async () => { throw new TypeError("fetch failed"); });
  storedAt(t, NOON);
  at(t, NOON + 10);
  await rank();
  assert.deepEqual([table("C20"), ratedBy()], [[DUE, MIDDAY, true], DUE]);
  storedAt(t, 20);
  at(t, 76);
  await rank();
  assert.deepEqual([table("C20"), ratedBy()], [[DUE, MIDDAY, false], DUE]);
});

test("closes asked for between the bell and the closing auction are marked as still trading", async (t) => {
  t.mock.method(globalThis, "fetch", async () => { throw new TypeError("fetch failed"); });
  const closes = db.prepare("SELECT found FROM closes").get()!.found as string;
  db.prepare("UPDATE closes SET found = ?, fetched_at = ?").run(JSON.stringify({ ...JSON.parse(closes) as object, partial: false }), past(5));
  at(t, 10);
  await rank();
  assert.deepEqual(table("C0"), [DUE, MIDDAY, true]);
});
