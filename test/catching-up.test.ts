// The app at home after days off: which prices it asks for, and what it stores.
import assert from "node:assert/strict";
import { beforeEach, test, type TestContext } from "node:test";
import { catchUp, dueSession, fillLost, lacking, lostAmong } from "../src/server/catch-up.ts";
import { hasCloses } from "../src/server/closes.ts";
import { barsOf, bulkStatus, saveBars, storedExtras } from "../src/server/bulk.ts";
import { db } from "../src/server/db.ts";
import { HttpError } from "../src/server/fetch.ts";
import { PRICE_READING } from "../src/server/yahoo.ts";
import { closedAt, sessionBefore } from "../src/shared/calendar.ts";
import { lastSessions } from "../src/shared/catch-up.ts";
import { companyNumbers } from "../src/shared/company-numbers.ts";
import { hasVolume } from "../src/shared/volume.ts";
import type { Bar, Company, History } from "../src/shared/types.ts";

const DUE = "2026-12-23", NOW = closedAt(DUE) + 3 * 3_600_000, DAYS = [DUE];
while (DAYS.length < 60) DAYS.unshift(sessionBefore(DAYS[0]!));
const NAMES = Array.from({ length: 40 }, (_, i) => `C${i}`);
/** What Yahoo has: every day whole, unless a test changes it. */
const yahoo = new Map<string, Bar[]>();
let asked: string[] = [];
/** How it answers for a stock by itself. */
let aloneFails = 404;
/** What it has by the hour, also of a day that it has lost. */
let hourly = new Map<string, Bar[]>();

const history = (symbol: string, bars: Bar[]): History => ({ symbol, bars, splits: [], dividends: [], firstTradeDate: null, fetchedAt: "" });
const at = (day: string) => closedAt(day) / 1000 - 3600;
const seconds = { close: closedAt(DUE) / 1000 };

/** Two hours of each day for some stocks beside another, or their closes before a day. C5 didn't trade on the 21st, and C6 is never among them. */
function beside(url: URL): Response {
  const names = url.searchParams.get("comparisons")!.split(","), by = url.searchParams, from = Number(by.get("period1"));
  asked.push(`${from ? "before" : "hours"} ${names.join()}`);
  const timestamp = DAYS.slice(-20).flatMap((day) => [at(day) - 3600, at(day)]);
  const comparisons = names.filter((name) => name !== "C6").map((symbol) => {
    const all = hourly.get(symbol)!, twice = (of: (b: Bar) => number) => all.slice(-20).flatMap((b) => (symbol === "C5" && b.time === "2026-12-21" ? [null, null] : [of(b), of(b)]));
    return { symbol, chartPreviousClose: from ? all.findLast((b) => at(b.time) < from)!.close + 0.01 : null, open: twice((b) => b.open), high: twice((b) => b.high), low: twice((b) => b.low), close: twice((b) => b.close) };
  });
  return Response.json({ chart: { result: [{ meta: {}, timestamp, comparisons }] } });
}

async function client(url: string): Promise<Response> {
  if (url.includes("comparisons")) return beside(new URL(url));
  if (url.includes("/chart/")) {
    asked.push(`alone ${new URL(url).pathname.split("/").at(-1)}`);
    throw new HttpError(aloneFails, "none");
  }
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
  // As the real ones do, with what was stored of a day that Yahoo has lost.
  const given = yahoo.get(symbol)!.slice(-days), had = new Set(given.map((b) => b.time));
  return history(symbol, [...barsOf(symbol).filter((b) => b.time <= given.at(-1)!.time && !had.has(b.time)), ...given].sort((a, b) => a.time.localeCompare(b.time)));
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
  aloneFails = 404;
  db.exec("DELETE FROM closes; DELETE FROM fetched; DELETE FROM prices; DELETE FROM without_hours; DELETE FROM untraded");
  NAMES.forEach((symbol, n) => yahoo.set(symbol, DAYS.map((time, i) => ({ time, open: 50 + n, high: 52 + n + i / 10, low: 49 + n, close: 50 + n + i / 10, volume: 1000 + i }))));
  hourly = new Map(yahoo);
});
/** Its next dividend is about due. */
const payer = (symbol: string) => db.prepare("UPDATE prices SET dividends = ? WHERE symbol = ?").run(JSON.stringify(["2026-03-24", "2026-06-23", "2026-09-22"].map((date) => ({ date, amount: 1 }))), symbol);
const isRight = (symbol: string) => assert.deepEqual(barsOf(symbol).map((b) => [b.time, b.close, b.volume]), yahoo.get(symbol)!.map((b) => [b.time, b.close, b.volume]), symbol);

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
  const failed = db.prepare("UPDATE prices SET outcome = 'failed', fetched_at = ?"), final = closedAt(DUE) + 80 * 60_000;
  failed.run(final);
  db.exec(`INSERT INTO fetched SELECT symbol, '${DUE}', '${DUE}' FROM prices`);
  await catchUp(NAMES, steps);
  assert.equal(count("month"), 20);
  for (const [symbol, bars] of whole) yahoo.set(symbol, bars);
  failed.run(final);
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
  // Four a year. The one of a year before drops out, and by their rhythm the next isn't due yet, though it came yesterday.
  const dividends = ["2025-12-23", "2026-04-20", "2026-07-20", "2026-10-19"].map((date) => ({ date, amount: 1 }));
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

test("a lost day goes in by its hours, five stocks to a request, and only where nothing is there of it", async () => {
  store(DUE);
  for (const symbol of NAMES.slice(0, 30)) saveBars(symbol, barsOf(symbol).filter((b) => b.time !== "2026-12-22"));
  const day = JSON.stringify({ days: ["2026-12-22"], close: [55], firstTrade: null, partial: false });
  for (const symbol of NAMES.slice(0, 5)) db.prepare("INSERT INTO closes VALUES (?, ?, 1)").run(symbol, day);
  assert.equal(await fillLost(NAMES, { now: NOW, client }), 29);
  assert.deepEqual(asked.slice(0, 4), ["hours C0,C1,C2,C3,C4", "hours C5,C6,C7,C8,C9", "alone C6", "before C5,C7,C8,C9"], "the closes of the first five are known");
  assert.equal(count("hours"), 6);
  const whole = yahoo.get("C3")!.at(-2)!, got = barsOf("C3").at(-2)!;
  assert.deepEqual([got.time, got.open, got.high, got.low, got.close, got.volume], ["2026-12-22", whole.open, Math.max(whole.high, 55), whole.low, 55, 0]);
  assert.equal(barsOf("C9").at(-2)!.close, yahoo.get("C9")!.at(-2)!.close + 0.01, "the official close, and not the last hour's");
  asked = [];
  assert.equal(await fillLost(NAMES, { now: NOW, client }), 0, "what is there isn't asked for again, nor what isn't to be had");
  assert.deepEqual(asked, []);
});

test("a stock that fails by itself takes nobody with it and is asked again, and a refusal ends it all", async () => {
  store(DUE);
  for (const symbol of NAMES.slice(0, 30)) saveBars(symbol, barsOf(symbol).filter((b) => b.time !== "2026-12-22"));
  // Nothing but empty places for C8, which isn't believed before it's asked for by itself.
  hourly.set("C8", hourly.get("C8")!.map((b) => ({ ...b, open: NaN })));
  aloneFails = 500;
  assert.equal(await fillLost(NAMES, { now: NOW, client }), 28);
  assert.deepEqual([asked.includes("alone C6"), asked.includes("alone C8")], [true, true]);
  asked = [];
  aloneFails = 429;
  await assert.rejects(fillLost(NAMES, { now: NOW, client }), /none/);
  assert.deepEqual(asked, ["hours C6,C8", "alone C6"]);
});

test("filling in a lost day doesn't make a stock that failed count as asked for", async () => {
  store(DUE);
  for (const symbol of NAMES) saveBars(symbol, barsOf(symbol).filter((b) => b.time !== "2026-12-21"));
  saveBars("C1", barsOf("C1").slice(0, -1));
  db.prepare("UPDATE prices SET outcome = 'failed', fetched_at = 5 WHERE symbol = 'C1'").run();
  await fillLost(NAMES, { now: NOW, client });
  assert.ok(barsOf("C1").some((b) => b.time === "2026-12-21"));
  assert.deepEqual({ ...db.prepare("SELECT outcome, fetched_at FROM prices WHERE symbol = 'C1'").get() }, { outcome: "failed", fetched_at: 5 });
  await catchUp(NAMES, steps);
  assert.equal(barsOf("C1").at(-1)!.time, DUE);
});

test("filling in a lost day that was cut off goes on at the next look, also on a later day", async () => {
  for (const [symbol, bars] of yahoo) yahoo.set(symbol, bars.filter((b) => b.time !== "2026-12-21"));
  const refused = async (url: string) => {
    if (count("hours") === 2 && url.includes("range=1mo&interval=60m&comp")) throw new HttpError(429, "too many");
    return client(url);
  };
  store("2026-12-22");
  assert.deepEqual(lostAmong(lastSessions("2026-12-22")), ["2026-12-21"]);
  await assert.rejects(fillLost(NAMES, { now: closedAt("2026-12-22") + 3 * 3_600_000, client: refused }), /too many/);
  asked = [];
  // The next session: all are a day behind, and none waits.
  assert.equal(await catchUp(NAMES, steps), true);
  assert.equal(count("hours"), 6, "but for the ten asked before");
  assert.ok(NAMES.filter((s) => s !== "C5" && s !== "C6").every((s) => barsOf(s).some((b) => b.time === "2026-12-21")));
  asked = [];
  assert.equal(await catchUp(NAMES, steps), false);
  assert.deepEqual([count("hours"), count("alone")], [0, 0], "one whose hours lack the day isn't asked again");
});

test("a payer near its next dividend is asked for by itself", async () => {
  store("2026-12-22");
  payer("C39");
  await catchUp(NAMES, steps);
  assert.deepEqual(asked.filter((a) => a.startsWith("month")), ["month C39"]);
});

/** Yahoo in the night: the answers for one stock leave the newest day out, and `still` last traded the day before. */
const atNight = (still: readonly string[], heads = true) => {
  const without = (symbol: string) => yahoo.get(symbol)!.slice(0, -1);
  const one = (kind: string) => async (symbol: string) => { asked.push(`${kind} ${symbol}`); return history(symbol, without(symbol)); };
  const short = async (url: string) => {
    const answer = (await (await client(url)).json()) as { spark: { result: { symbol: string; response: { timestamp?: number[]; meta: Record<string, number> }[] }[] } };
    for (const { symbol, response: [entry] } of answer.spark.result) {
      if (!heads) Object.assign(entry!, { timestamp: undefined, meta: {} });
      else if (still.includes(symbol)) Object.assign(entry!, { timestamp: undefined, meta: { ...entry!.meta, regularMarketTime: at("2026-12-22") } });
    }
    return Response.json(answer);
  };
  return { client: short, whole: one("whole"), month: one("month") };
};
const lastDays = (symbols: readonly string[]) => [...new Set(symbols.map((s) => barsOf(s).at(-1)!.time))];

test("what came without the newest day in the night gets it in the short form at once", async () => {
  store("2026-12-18");
  assert.equal(await catchUp(NAMES, { ...steps, ...atNight([]) }), true);
  assert.deepEqual([count("month") + count("whole"), count("latest"), lastDays(NAMES), lacking()], [40, 2, [DUE], 0]);
});

test("a stock whose short answer is headed by an earlier day is fetched by itself, and gets nothing of that day", async () => {
  store("2026-12-22");
  const short = async (url: string) => {
    const answer = (await (await client(url)).json()) as { spark: { result: { symbol: string; response: { meta: Record<string, number> }[] }[] } };
    for (const { symbol, response: [entry] } of answer.spark.result) if (symbol === "C7") Object.assign(entry!.meta, { regularMarketTime: at("2026-12-22"), regularMarketVolume: 14_000_000 });
    return Response.json(answer);
  };
  await catchUp(NAMES, { ...steps, client: short });
  assert.ok(asked.some((a) => a.endsWith(" C7")), asked.join());
  assert.deepEqual(barsOf("C7").at(-1), yahoo.get("C7")!.at(-1));
});

test("a stock whose day came empty is asked for again at each look, and it isn't complete until then", async () => {
  store("2026-12-18");
  await catchUp(NAMES, { ...steps, ...atNight([], false) });
  assert.deepEqual([lastDays(NAMES), lacking()], [["2026-12-22"], 40]);
  assert.deepEqual([bulkStatus(NAMES, false).complete, bulkStatus(NAMES, false, lacking()).complete], [true, false]);
  // Two have their turn to be fetched whole.
  asked = [];
  await catchUp(NAMES, { ...steps, ...atNight([], false), now: NOW + 3_600_000 });
  assert.deepEqual([count("month"), count("whole"), lacking()], [0, 2, 40], "not one by one");
  asked = [];
  assert.equal(await catchUp(NAMES, { ...steps, now: NOW + 2 * 3_600_000 }), true);
  assert.deepEqual([asked, lastDays(NAMES), lacking()], [["latest 20", "latest 20"], [DUE], 0]);
});

test("one that didn't trade is known by its last trade, asked about once more, and then left alone", async () => {
  store("2026-12-22");
  const night = atNight(["C7"]), look = async (hours: number) => { asked = [];
    await catchUp(NAMES, { ...steps, ...night, now: NOW + hours * 3_600_000 });
    return asked;
  };
  await look(0);
  assert.deepEqual([barsOf("C7").at(-1)!.time, lacking()], ["2026-12-22", 0]);
  assert.deepEqual(await look(1), ["latest 1"]);
  assert.deepEqual(await look(2), []);
});

test("a last trade that Yahoo named too late is put right an hour later", async () => {
  store("2026-12-22");
  await catchUp(NAMES, { ...steps, ...atNight(["C7"]) });
  assert.equal(await catchUp(NAMES, { ...steps, now: NOW + 3_600_000 }), true);
  isRight("C7");
});

test("once the next session has begun, a stock without the day is asked for by itself, and only once", async (t) => {
  store("2026-12-22");
  // What is stored carries the clock's time, so the evening before needs its own: by the real one it's past the bell of the 24th for good.
  const noon = closedAt("2026-12-24") - 2 * 3_600_000, given = { ...steps, ...atNight([]), now: noon }, clock = t.mock.method(Date, "now", () => NOW);
  await catchUp(NAMES, { ...steps, ...atNight([], false) });
  clock.mock.mockImplementation(() => noon);
  asked = [];
  await catchUp(NAMES, given);
  assert.deepEqual([count("month") + count("whole"), count("latest")], [40, 0]);
  asked = [];
  await catchUp(NAMES, given);
  assert.deepEqual([count("month"), count("latest"), lacking()], [0, 0, 0]);
});

test("where the last trades of very many are of the day before, Yahoo itself is behind, and none is believed", async () => {
  store("2026-12-22");
  const late = atNight(NAMES.slice(0, 30)), look = (hours: number) => catchUp(NAMES, { ...steps, ...late, now: NOW + hours * 3_600_000 });
  await look(0);
  assert.equal(lacking(), 30);
  await look(1);
  assert.equal(lacking(), 30, "nor when it says so again");
  await catchUp(NAMES, { ...steps, now: NOW + 2 * 3_600_000 });
  assert.deepEqual([lastDays(NAMES), lacking()], [[DUE], 0]);
});

test("a stock with its last days alone though it has traded for years is fetched whole, at each look where that fails", async () => {
  store("2026-12-22");
  const last = (symbol: string, first: string, fetched: number) => { saveBars(symbol, [yahoo.get(symbol)!.at(-1)!]);
    db.prepare("UPDATE prices SET fetched_at = ?, first_trade = ? WHERE symbol = ?").run(fetched, first, symbol); };
  last("C7", "2019-05-01", 1);
  last("C8", DUE, past(80));
  const wholeOf = async (given: object) => { asked = []; await catchUp(["C7", "C8"], { ...steps, ...given }); return asked.filter((a) => a === "whole C7").length; };
  assert.equal(await wholeOf({ whole: async (symbol: string) => { asked.push(`whole ${symbol}`); throw new Error("Only the last days came"); } }), 1);
  assert.equal(barsOf("C7").length, 1, "what was there stays");
  assert.equal(await wholeOf({}), 1);
  isRight("C7");
  assert.equal(barsOf("C8").length, 1, "this one is new");
});

const past = (minutes: number) => closedAt(DUE) + minutes * 60_000;
/** Looks so long after the close, with the clock of the store there too. Gives what was asked. */
async function lookAt(t: TestContext, minutes: number, given: object = {}) {
  t.mock.method(Date, "now", () => past(minutes));
  asked = [];
  await catchUp(NAMES, { ...steps, now: past(minutes), ...given });
  return asked;
}
/** The closing auction of some comes late. */
const moveCloses = () => { for (const symbol of NAMES.slice(0, 10)) yahoo.set(symbol, yahoo.get(symbol)!.map((b) => (b.time === DUE ? { ...b, close: b.close + 0.5, volume: b.volume * 2 } : b))); };

test("some minutes after the close the new day comes in the short form alone, and all of it once more when it's final", async (t) => {
  store("2026-12-22");
  payer("C39");
  assert.equal(dueSession(past(4)), "2026-12-22");
  assert.deepEqual([await lookAt(t, 6), lastDays(NAMES), lacking()], [["latest 20", "latest 20"], [DUE], 0]);
  assert.deepEqual(await lookAt(t, 66), [], "not again before it's final");
  moveCloses();
  const second = await lookAt(t, 76);
  assert.deepEqual([second.filter((a) => a.startsWith("latest")).length, second.includes("month C39"), second.filter((a) => a.startsWith("whole")).length], [2, true, 2]);
  NAMES.forEach(isRight);
  assert.deepEqual(await lookAt(t, 140), []);
});

test("where the final prices can't be had, those from right after the close stay, count, and are asked for again", async (t) => {
  store("2026-12-22");
  payer("C3");
  await lookAt(t, 6);
  moveCloses();
  await assert.rejects(lookAt(t, 76, { client: async () => { throw new HttpError(429, "refused"); } }), /refused/);
  assert.deepEqual([lastDays(NAMES), lacking(), bulkStatus(NAMES, false, lacking()).complete], [[DUE], 0, true]);
  // The payer comes by itself, and fails.
  await lookAt(t, 91, { month: async () => { throw new Error("no answer"); } });
  assert.notEqual(barsOf("C3").at(-1)!.close, yahoo.get("C3")!.at(-1)!.close);
  await lookAt(t, 106);
  NAMES.forEach(isRight);
});

test("what was fetched whole before the prices were final is asked for once more, too", async (t) => {
  store(DUE);
  db.prepare("UPDATE prices SET fetched_at = ?").run(past(30));
  moveCloses();
  const got = await lookAt(t, 80);
  assert.equal(got.filter((a) => a.startsWith("latest")).length, 2);
  NAMES.forEach(isRight);
});

test("one that didn't trade is left alone right after the close, and one that split comes by itself", async (t) => {
  store("2026-12-22");
  yahoo.set("C7", yahoo.get("C7")!.map((b) => ({ ...b, close: b.close / 4, high: b.high / 4, low: b.low / 4 })));
  const night = atNight(["C8"]);
  assert.deepEqual(await lookAt(t, 6, { client: night.client }), ["latest 20", "latest 20", "month C7"]);
  assert.equal(lacking(), 0);
});

test("an app closed after the first round has that day once more with the next one, its volume too", async (t) => {
  const whole = new Map(yahoo), before = "2026-12-22", minutes = (closedAt(before) - closedAt(DUE)) / 60_000;
  store("2026-12-21");
  // What there is six minutes after the close: the closes are right, and half of the volume is in.
  for (const [symbol, bars] of whole) yahoo.set(symbol, bars.filter((b) => b.time <= before).map((b) => (b.time === before ? { ...b, volume: b.volume / 2 } : b)));
  seconds.close = closedAt(before) / 1000;
  await lookAt(t, minutes + 6);
  assert.equal(barsOf("C0").at(-1)!.volume, whole.get("C0")!.at(-2)!.volume / 2);
  for (const [symbol, bars] of whole) yahoo.set(symbol, bars);
  seconds.close = closedAt(DUE) / 1000;
  for (const minutes of [6, 80]) await lookAt(t, minutes);
  NAMES.forEach(isRight);
});
