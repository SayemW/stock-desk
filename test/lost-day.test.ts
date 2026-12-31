// A day in the middle that Yahoo lists without a price and still has by the hour, as 22 December 2026 on the day after.
import assert from "node:assert/strict";
import { test } from "node:test";
import { closedAt } from "../src/shared/calendar.ts";
import type { IntradayBar } from "../src/shared/intraday.ts";
import { fromHours, lostDays, storedDays, withDays } from "../src/shared/lost-day.ts";
import type { Bar } from "../src/shared/types.ts";
import { parseChart, type ChartAnswer } from "../src/shared/yahoo-chart.ts";

const { download, keptPrices } = await import("../src/server/bulk.ts");
const { history, recentHistory } = await import("../src/server/yahoo.ts");
const DAYS = ["2026-12-16", "2026-12-17", "2026-12-18", "2026-12-21", "2026-12-22", "2026-12-23"], LOST = "2026-12-22";
const opens = (day: string) => Date.parse(`${day}T14:30:00Z`) / 1000;
const answer = (times: number[], closes: (number | null)[], volume = 1000, previous?: number): ChartAnswer => ({ chart: { result: [{
  meta: { exchangeTimezoneName: "America/New_York", chartPreviousClose: previous },
  timestamp: times,
  indicators: { quote: [{ open: closes, high: closes.map((c) => c && c + 1), low: closes.map((c) => c && c - 1), close: closes, volume: closes.map((c) => c && volume) }] },
}] } });
const long = answer(DAYS.map(opens), [10, 11, 12, 13, null, 15]), all = parseChart("AAA", long);
/** Two hours of each day, the second at the day's close or, on the lost day, two cents off it. */
const HOURS = DAYS.flatMap((day) => [opens(day), opens(day) + 3600]), BY_HOUR = [10, 10, 11, 11, 12, 12, 13, 13, 13.5, 14.02, 15, 15];
const hours = HOURS.map((at, i): IntradayBar => ({ at, open: BY_HOUR[i]!, high: BY_HOUR[i]! + 1, low: BY_HOUR[i]! - 1, close: BY_HOUR[i]!, volume: 250 }));
const none = new Map<string, number>();
const line = (bar: Bar | undefined) => bar && [bar.time.slice(8), bar.open, +bar.high.toFixed(2), bar.low, bar.close, bar.volume];

test("a day counts as lost where it's listed without a price, but not the latest and none before the first", () => {
  assert.deepEqual(lostDays(long, all), [LOST]);
  for (const closes of [[10, 11, 12, 13, 14, null], [null, null, 12, 13, 14, 15]]) {
    const other = answer(DAYS.map(opens), closes);
    assert.deepEqual(lostDays(other, parseChart("AAA", other)), []);
  }
  assert.deepEqual(lostDays({ chart: { result: [] } }, all), []);
});

test("its hours make the day, with the close that Yahoo names, and no volume", () => {
  const made = (named?: number, symbol = "AAA") => line(fromHours({ ...all, symbol }, [LOST], hours, named === undefined ? none : new Map([[LOST, named]]))[0]);
  assert.deepEqual(made(14), ["22", 13.5, 15.02, 12.5, 14, 0]);
  assert.deepEqual(made(), ["22", 13.5, 15.02, 12.5, 14.02, 0], "Yahoo names none");
  assert.deepEqual(made(140)?.[4], 14.02, "another day's, or on other shares");
  assert.deepEqual(made(15.3), ["22", 13.5, 15.3, 12.5, 15.3, 0], "the closing auction can go beyond the hours");
  assert.deepEqual([made(14.01, "^X")?.[4], made(13, "^X")?.[4]], [14.01, 14.02], "an index's has to be near");
  assert.deepEqual(withDays(all, fromHours(all, [LOST], hours, none)).bars.map((b) => b.time), DAYS);
});

test("a stored day of an index loses its volume, which may have been half of it", () => {
  const index = { ...all, symbol: "^X" }, day = { ...all.bars[3]!, time: LOST };
  assert.equal(storedDays(index, [LOST], [...all.bars.slice(0, 4), day])[0]!.volume, 0);
});

test("hours on other shares than the days make none, nor do too few days to tell", () => {
  assert.deepEqual(fromHours(all, [LOST], hours.map((h) => ({ ...h, high: h.high * 10 })), none), []);
  assert.deepEqual(fromHours({ ...all, bars: all.bars.slice(-2) }, [LOST], hours, none), []);
  assert.deepEqual(fromHours(all, [LOST], hours.filter((h) => h.at < opens(LOST)), none), []);
});

test("a day that was stored comes back as it was, unless a split lies between or it wasn't over", () => {
  const day: Bar = { time: LOST, open: 1, high: 2, low: 1, close: 14, volume: 77 }, had = (bars: Bar[]) => storedDays(all, [LOST], bars);
  const before = all.bars.filter((b) => b.time < LOST);
  assert.deepEqual(had([...before, day]), [day]);
  assert.deepEqual(had([...before, { ...day, partial: true }]), []);
  assert.deepEqual(had([...before.map((b) => ({ ...b, close: b.close * 2 })), day]), []);
  assert.deepEqual(had([day]), []);
});

test("a stored day comes back however long ago it was, and on the shares of today after a split", () => {
  const later = [...DAYS, ...Array.from({ length: 20 }, (_, i) => new Date(Date.parse("2026-12-24") + i * 86_400_000).toISOString().slice(0, 10))];
  const old = answer(later.map(opens), later.map((day) => (day === LOST ? null : 15))), now = parseChart("AAA", old);
  assert.deepEqual([lostDays(old, now), lostDays(old, now, 10)], [[LOST], []]);
  // Two for one since: what was stored is on the shares from before.
  const halved = { ...all, splits: [{ date: "2026-12-23", ratio: 2 }] }, day: Bar = { time: LOST, open: 26, high: 30, low: 25, close: 28, volume: 77 };
  const had = [...all.bars.filter((b) => b.time < LOST).map((b) => ({ ...b, close: b.close * 2 })), day];
  assert.deepEqual(storedDays(halved, [LOST], had), [{ time: LOST, open: 13, high: 15, low: 12.5, close: 14, volume: 154 }]);
  // The first of two splits is in what was stored already.
  assert.equal(storedDays({ ...halved, splits: [{ date: "2026-12-23", ratio: 0.1 }, { date: "2026-12-24", ratio: 2 }] }, [LOST], had)[0]!.close, 14);
  // Stored on today's shares already.
  assert.deepEqual(storedDays(halved, [LOST], [...all.bars.filter((b) => b.time < LOST), day]), [day]);
});

/** Yahoo without the day, but for its hours and its close. Says what was asked for. */
function yahoo(t: { mock: typeof import("node:test").mock }) {
  const state = { asked: [] as string[], long, spark: true };
  t.mock.method(Date, "now", () => closedAt("2026-12-23") + 7_200_000);
  // Without the pauses between requests.
  t.mock.method(globalThis, "setTimeout", (then: () => void) => setImmediate(then));
  t.mock.method(globalThis, "fetch", async (url: string | URL) => {
    const { pathname, searchParams: by } = new URL(String(url));
    const isSpark = pathname.endsWith("/spark"), names = by.get("symbols")?.split(",") ?? [];
    state.asked.push(isSpark ? `spark ${names.length}` : by.get("interval") === "60m" ? "hours" : by.get("range") ?? (Number(by.get("period1")) > 0 ? "close" : "all"));
    if (isSpark) return state.spark ? Response.json({ spark: { result: names.map((symbol) => ({ symbol, response: [{ meta: { chartPreviousClose: 14 }, timestamp: [opens("2026-12-23")], indicators: { quote: [{ close: [15] }] } }] })) } }) : new Response("no", { status: 500 });
    if (by.get("interval") === "60m") return Response.json(answer(HOURS, BY_HOUR, 250));
    return Response.json(state.asked.at(-1) === "close" ? answer([], [], 0, 14) : state.long);
  });
  return state;
}

test("a download has the day of every stock, with the closes of 20 in one request, and keeps what it has", async (t) => {
  const state = yahoo(t), symbols = ["LOSTA", "LOSTB", "LOSTC"], said: string[] = [];
  t.mock.method(console, "log", (text: string) => said.push(text));
  await download(symbols, (symbol) => recentHistory(symbol, keptPrices(symbol)));
  assert.deepEqual(state.asked.splice(0), ["5y", "hours", "spark 3", "5y", "hours", "5y", "hours"]);
  for (const symbol of symbols) assert.deepEqual(line(keptPrices(symbol)!.bars.at(-2)), ["22", 13.5, 15.02, 12.5, 14, 0]);
  await download(symbols, (symbol) => recentHistory(symbol, keptPrices(symbol)), { since: Date.now() });
  assert.deepEqual(state.asked.splice(0), ["5y", "5y", "5y"], "it's stored by now");
  state.long = answer(DAYS.map(opens), [10, 11, 12, 13, 14.1, 15]);
  await download(["LOSTA"], (symbol) => recentHistory(symbol, keptPrices(symbol)), { since: Date.now() });
  assert.equal(keptPrices("LOSTA")!.bars.at(-2)!.close, 14.1, "once Yahoo has it again, Yahoo's counts");
  assert.deepEqual(said.map((text) => text.match(/\d+/g)!.map(Number)), [[0, 3, 0], [3, 0, 0]]);
});

test("where the closes of many can't be had, and for a single stock, each is asked for by itself", async (t) => {
  const state = yahoo(t);
  state.spark = false;
  await download(["LOSTD", "LOSTE"], (symbol) => recentHistory(symbol));
  assert.deepEqual(state.asked.splice(0), ["5y", "hours", "spark 2", "close", "5y", "hours", "close"]);
  assert.equal(keptPrices("LOSTE")!.bars.at(-2)!.close, 14);
  assert.deepEqual(line((await history("LOSTF")).bars.at(-2)), ["22", 13.5, 15.02, 12.5, 14, 0]);
  assert.deepEqual(state.asked, ["all", "hours", "close"]);
});
