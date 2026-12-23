// The app at home after days off: which prices it asks for, and what it stores.
import assert from "node:assert/strict";
import { beforeEach, test } from "node:test";
import { catchUp } from "../src/server/catch-up.ts";
import { hasCloses } from "../src/server/closes.ts";
import { barsOf, saveBars, storedExtras } from "../src/server/bulk.ts";
import { db } from "../src/server/db.ts";
import { HttpError } from "../src/server/fetch.ts";
import { PRICE_READING } from "../src/server/yahoo.ts";
import { closedAt, sessionBefore } from "../src/shared/calendar.ts";
import { companyNumbers } from "../src/shared/company-numbers.ts";
import { hasVolume } from "../src/shared/volume.ts";
import type { Bar, Company, History } from "../src/shared/types.ts";

const DUE = "2026-12-23", NOW = closedAt(DUE) + 3 * 3_600_000, DAYS = [DUE];
while (DAYS.length < 60) DAYS.unshift(sessionBefore(DAYS[0]!));
const NAMES = Array.from({ length: 40 }, (_, i) => `C${i}`);
/** What Yahoo has: every day whole, unless a test changes it. */
const yahoo = new Map<string, Bar[]>();
let asked: string[] = [];

const history = (symbol: string, bars: Bar[]): History => ({ symbol, bars, splits: [], dividends: [], firstTradeDate: null, fetchedAt: "" });
const at = (day: string) => closedAt(day) / 1000 - 3600;
const seconds = { close: closedAt(DUE) / 1000 };

async function client(url: string): Promise<Response> {
  const query = new URL(url).searchParams, isShort = query.get("range") === "1d", symbols = query.get("symbols")!.split(",");
  asked.push(`${isShort ? "latest" : "closes"} ${symbols.length}`);
  const result = symbols.map((symbol) => {
    const all = yahoo.get(symbol)!, bars = isShort ? all.slice(-1) : all, last = all.at(-1)!;
    return { symbol, response: [{ timestamp: bars.map((b) => at(b.time)), indicators: { quote: [{ close: bars.map((b) => b.close) }] }, meta: {
      chartPreviousClose: all.at(-2)!.close, regularMarketDayHigh: last.high, regularMarketDayLow: last.low, regularMarketVolume: last.volume,
      firstTradeDate: at("1990-01-02"), regularMarketTime: seconds.close, currentTradingPeriod: { regular: { end: seconds.close } } } }] };
  });
  return Response.json({ spark: { result } });
}
const single = (kind: string, days: number) => async (symbol: string) => {
  asked.push(`${kind} ${symbol}`);
  return history(symbol, [...barsOf(symbol).filter((b) => b.time < yahoo.get(symbol)!.at(-days)!.time), ...yahoo.get(symbol)!.slice(-days)]);
};
const steps = { client, whole: single("whole", 60), month: single("month", 20), now: NOW };
const count = (kind: string) => asked.filter((a) => a.startsWith(kind)).length;

/** Stored up to `day`, fetched that evening, and each stock whole a day apart so that the round is even. */
function store(day: string) {
  for (const symbol of NAMES) {
    db.prepare("INSERT OR REPLACE INTO prices (symbol, outcome, bars, fetched_at, splits, dividends, reading) VALUES (?, 'ok', '[]', 1, '[]', '[]', ?)").run(symbol, PRICE_READING);
    saveBars(symbol, yahoo.get(symbol)!.filter((b) => b.time <= day));
    db.prepare("UPDATE prices SET fetched_at = ? WHERE symbol = ?").run(closedAt(day) + 2 * 3_600_000, symbol);
  }
}

beforeEach(() => {
  asked = [];
  db.exec("DELETE FROM closes; DELETE FROM fetched; DELETE FROM prices");
  NAMES.forEach((symbol, n) => yahoo.set(symbol, DAYS.map((time, i) => ({ time, open: 50 + n, high: 52 + n + i / 10, low: 49 + n, close: 50 + n + i / 10, volume: 1000 + i }))));
});
const closesOf = (symbol: string) => barsOf(symbol).map((b) => [b.time, b.close, b.volume]);
const isRight = (symbol: string) => assert.deepEqual(closesOf(symbol), yahoo.get(symbol)!.map((b) => [b.time, b.close, b.volume]), symbol);

test("an ordinary day takes a request for 20 stocks and a twentieth of them whole", async () => {
  store("2026-12-22");
  assert.equal(await catchUp(NAMES, steps), true);
  assert.deepEqual([count("latest"), count("whole"), count("month"), count("closes")], [2, 2, 0, 0]);
  NAMES.forEach(isRight);
  asked = [];
  assert.equal(await catchUp(NAMES, steps), false, "and then there's nothing to fetch");
  assert.deepEqual(asked, []);
});

test("days off are made good, and a stop halfway harms nothing", async () => {
  store("2026-12-15");
  let left = 15;
  const month = async (symbol: string) => {
    if (!left--) throw new HttpError(429, "refused");
    return steps.month(symbol);
  };
  // Without the pauses after a refusal, the stop is any other error 25 times in a row.
  const broken = async (symbol: string) => { if (left <= 0) throw new Error("no connection"); return month(symbol); };
  await assert.rejects(catchUp(NAMES, { ...steps, month: broken, whole: broken }), /no connection/);
  assert.equal(NAMES.filter((s) => barsOf(s).at(-1)!.time === DUE).length, 15);
  assert.ok(NAMES.every((s) => ["2026-12-15", DUE].includes(barsOf(s).at(-1)!.time)), "each stock is as it was, or whole");
  await catchUp(NAMES, steps);
  NAMES.forEach(isRight);
});

test("a stock that split is fetched by itself, though only one day is missing", async () => {
  store("2026-12-22");
  yahoo.set("C7", yahoo.get("C7")!.map((b) => ({ ...b, close: b.close / 4, high: b.high / 4, low: b.low / 4 })));
  await catchUp(NAMES, steps);
  assert.ok(asked.includes("month C7"));
});

test("a day taken out by hand comes back after the next close", async () => {
  store("2026-12-22");
  saveBars("C9", barsOf("C9").filter((b) => b.time !== "2026-12-17"));
  db.prepare("UPDATE prices SET fetched_at = 1 WHERE symbol = 'C9'").run();
  await catchUp(NAMES, steps);
  isRight("C9");
  assert.equal(count("month"), 1);
});

test("a day that Yahoo has lost for all is asked for with a few stocks, until it's back", async () => {
  const whole = new Map(yahoo), lose = (b: Bar) => (b.time === "2026-12-21" ? { ...b, volume: 0 } : b);
  for (const [symbol, bars] of yahoo) yahoo.set(symbol, bars.map(lose));
  store(DUE);
  db.exec("UPDATE prices SET fetched_at = 1");
  db.exec(`INSERT INTO fetched SELECT symbol, '${DUE}', '${DUE}' FROM prices`);
  await catchUp(NAMES, steps);
  assert.equal(count("month"), 20);
  for (const [symbol, bars] of whole) yahoo.set(symbol, bars);
  db.exec("UPDATE prices SET fetched_at = 1");
  await catchUp(NAMES, steps);
  assert.ok(NAMES.every((s) => barsOf(s).every(hasVolume)));
});

test("in trading hours the day before isn't taken from the short form, which is about today by then", async () => {
  store("2026-12-21");
  const noon = closedAt(DUE) - 4 * 3_600_000;
  await catchUp(NAMES, { ...steps, now: noon });
  assert.deepEqual([count("latest"), count("month")], [0, 40]);
  assert.equal(hasCloses("2026-12-01"), false, "so few are there sooner by themselves");
});

test("a dividend that the short form doesn't tell of leaves the yield as it was, and not a quarter lower", async () => {
  store("2026-12-22");
  // Four a year. The next one was yesterday's, and the one of a year before drops out.
  const dividends = ["2025-12-23", "2026-03-24", "2026-06-23", "2026-09-22"].map((date) => ({ date, amount: 1 }));
  db.prepare("UPDATE prices SET dividends = ?").run(JSON.stringify(dividends));
  db.exec("INSERT INTO fetched SELECT symbol, '2026-12-22', '2026-12-22' FROM prices");
  const paid = () => {
    const extras = storedExtras().get("C39")!, company = { symbol: "C39", shares: 1, currency: null, quarters: [], years: [] } as unknown as Company;
    const { dividendYield } = companyNumbers(company, { ...history("C39", [{ ...barsOf("C39").at(-1)!, close: 100 }]), ...extras }, [], false, Date.parse("2026-12-28"));
    return dividendYield;
  };
  await catchUp(NAMES, { ...steps, whole: (symbol) => { assert.notEqual(symbol, "C39"); return steps.whole(symbol); } });
  assert.equal(barsOf("C39").at(-1)!.time, DUE);
  assert.equal(paid(), 4);
  db.exec("DELETE FROM fetched WHERE symbol = 'C39'");
  assert.equal(paid(), 3, "which is what it would say without knowing the day");
});
