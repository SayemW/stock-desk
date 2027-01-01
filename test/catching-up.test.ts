// The app at home after days off: which prices it asks for, and what it stores.
import assert from "node:assert/strict";
import { beforeEach, test } from "node:test";
import { catchUp, fillLost, lacking, lackingLoaded, lostAmong } from "../src/server/catch-up.ts";
import { hasCloses } from "../src/server/closes.ts";
import { barsOf, bulkStatus, saveBars, storedExtras } from "../src/server/bulk.ts";
import { db } from "../src/server/db.ts";
import { HttpError } from "../src/server/fetch.ts";
import { closedAt } from "../src/shared/calendar.ts";
import { lastSessions } from "../src/shared/catch-up.ts";
import { companyNumbers } from "../src/shared/company-numbers.ts";
import { hasVolume } from "../src/shared/volume.ts";
import type { Bar, Company } from "../src/shared/types.ts";
import { anew, atNight, at, client, count, DUE, history, isRight, lastDays, NAMES, NOW, past, payer, seen, steps, store, yahoo } from "./made-up-home.ts";

beforeEach(anew);

test("an ordinary day takes a request for 20 stocks and a twentieth of them whole", async () => {
  store("2026-12-22");
  assert.equal(await catchUp(NAMES, steps), true);
  assert.deepEqual([count("latest"), count("whole"), count("month"), count("closes")], [2, 2, 0, 0]);
  NAMES.forEach(isRight);
  seen.asked = [];
  assert.equal(await catchUp(NAMES, steps), false, "and then there's nothing to fetch");
  assert.deepEqual(seen.asked, []);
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
  assert.ok(seen.asked.includes("month C7"));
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
  assert.deepEqual(seen.asked.slice(0, 4), ["hours C0,C1,C2,C3,C4", "hours C5,C6,C7,C8,C9", "alone C6", "before C5,C7,C8,C9"], "the closes of the first five are known");
  assert.equal(count("hours"), 6);
  const whole = yahoo.get("C3")!.at(-2)!, got = barsOf("C3").at(-2)!;
  assert.deepEqual([got.time, got.open, got.high, got.low, got.close, got.volume], ["2026-12-22", whole.open, Math.max(whole.high, 55), whole.low, 55, 0]);
  assert.equal(barsOf("C9").at(-2)!.close, yahoo.get("C9")!.at(-2)!.close + 0.01, "the official close, and not the last hour's");
  seen.asked = [];
  assert.equal(await fillLost(NAMES, { now: NOW, client }), 0, "what is there isn't asked for again, nor what isn't to be had");
  assert.deepEqual(seen.asked, []);
});

test("a stock that fails by itself takes nobody with it and is asked again, and a refusal ends it all", async () => {
  store(DUE);
  for (const symbol of NAMES.slice(0, 30)) saveBars(symbol, barsOf(symbol).filter((b) => b.time !== "2026-12-22"));
  // Nothing but empty places for C8, which isn't believed before it's asked for by itself.
  seen.hourly.set("C8", seen.hourly.get("C8")!.map((b) => ({ ...b, open: NaN })));
  seen.aloneFails = 500;
  assert.equal(await fillLost(NAMES, { now: NOW, client }), 28);
  assert.deepEqual([seen.asked.includes("alone C6"), seen.asked.includes("alone C8")], [true, true]);
  seen.asked = [];
  seen.aloneFails = 429;
  await assert.rejects(fillLost(NAMES, { now: NOW, client }), /none/);
  assert.deepEqual(seen.asked, ["hours C6,C8", "alone C6"]);
});

test("a stock that couldn't be had is taken off once and not twice where it's counted whether nearly all are there", async () => {
  store("2026-12-21");
  await assert.doesNotReject(catchUp(NAMES, { ...steps, month: async (symbol) => { if (symbol === "C7") throw new Error("out"); return steps.month(symbol); } }));
  const all = [...NAMES, ...Array.from({ length: 80 }, (_, n) => `E${n}`)], add = db.prepare("INSERT INTO prices (symbol, outcome, fetched_at) VALUES (?, 'none', ?)");
  for (const symbol of all.slice(NAMES.length)) add.run(symbol, NOW);
  assert.deepEqual([lacking(), lackingLoaded()], [1, 0]);
  // 119 of 120 are more than 99 in 100, 118 aren't.
  assert.deepEqual([lackingLoaded(), lacking()].map((n) => bulkStatus(all, false, n).complete), [true, false]);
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
  seen.asked = [];
  // The next session: all are a day behind, and none waits.
  assert.equal(await catchUp(NAMES, steps), true);
  assert.equal(count("hours"), 6, "but for the ten asked before");
  assert.ok(NAMES.filter((s) => s !== "C5" && s !== "C6").every((s) => barsOf(s).some((b) => b.time === "2026-12-21")));
  seen.asked = [];
  assert.equal(await catchUp(NAMES, steps), false);
  assert.deepEqual([count("hours"), count("alone")], [0, 0], "one whose hours lack the day isn't asked again");
});

test("a payer near its next dividend is asked for by itself", async () => {
  store("2026-12-22");
  payer("C39");
  await catchUp(NAMES, steps);
  assert.deepEqual(seen.asked.filter((a) => a.startsWith("month")), ["month C39"]);
});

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
  assert.ok(seen.asked.some((a) => a.endsWith(" C7")), seen.asked.join());
  assert.deepEqual(barsOf("C7").at(-1), yahoo.get("C7")!.at(-1));
});

test("a stock whose day came empty is asked for again at each look, and it isn't complete until then", async () => {
  store("2026-12-18");
  await catchUp(NAMES, { ...steps, ...atNight([], false) });
  assert.deepEqual([lastDays(NAMES), lacking()], [["2026-12-22"], 40]);
  assert.deepEqual([bulkStatus(NAMES, false).complete, bulkStatus(NAMES, false, lacking()).complete], [true, false]);
  // Two have their turn to be fetched whole.
  seen.asked = [];
  await catchUp(NAMES, { ...steps, ...atNight([], false), now: NOW + 3_600_000 });
  assert.deepEqual([count("month"), count("whole"), lacking()], [0, 2, 40], "not one by one");
  seen.asked = [];
  assert.equal(await catchUp(NAMES, { ...steps, now: NOW + 2 * 3_600_000 }), true);
  assert.deepEqual([seen.asked, lastDays(NAMES), lacking()], [["latest 20", "latest 20"], [DUE], 0]);
});

test("one that didn't trade is known by its last trade, asked about once more, and then left alone", async () => {
  store("2026-12-22");
  const night = atNight(["C7"]), look = async (hours: number) => { seen.asked = [];
    await catchUp(NAMES, { ...steps, ...night, now: NOW + hours * 3_600_000 });
    return seen.asked;
  };
  await look(0);
  assert.deepEqual([barsOf("C7").at(-1)!.time, lacking()], ["2026-12-22", 0]);
  assert.deepEqual(await look(1), ["latest 1"]);
  assert.deepEqual(await look(2), []);
});

test("one that didn't trade is known for that too where its day is listed at its last close", async () => {
  store("2026-12-22");
  // As for 144 stocks in the night after 31 December 2026, a few with another price in the head. Another one in the list is a trade that the head doesn't know of yet.
  const lists = (price: (last: number) => number) => async (url: string) => {
    const answer = (await (await client(url)).json()) as { spark: { result: { symbol: string; response: { meta: object; indicators: object }[] }[] } }, last = yahoo.get("C7")!.at(-2)!.close;
    for (const { symbol, response: [entry] } of answer.spark.result) {
      if (symbol === "C7") Object.assign(entry!, { meta: { regularMarketTime: at("2026-12-22"), regularMarketPrice: last + 0.06, chartPreviousClose: last + 0.06 }, indicators: { quote: [{ close: [price(last)] }] } });
    }
    return Response.json(answer);
  };
  await catchUp(NAMES, { ...steps, ...atNight([]), client: lists((last) => last * 1.001) });
  assert.equal(lacking(), 1);
  await catchUp(NAMES, { ...steps, ...atNight([]), client: lists((last) => last), now: NOW + 3_600_000 });
  assert.deepEqual([barsOf("C7").at(-1)!.time, lacking()], ["2026-12-22", 0]);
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
  seen.asked = [];
  await catchUp(NAMES, given);
  assert.deepEqual([count("month") + count("whole"), count("latest")], [40, 0]);
  seen.asked = [];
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
  const wholeOf = async (given: object) => { seen.asked = []; await catchUp(["C7", "C8"], { ...steps, ...given }); return seen.asked.filter((a) => a === "whole C7").length; };
  assert.equal(await wholeOf({ whole: async (symbol: string) => { seen.asked.push(`whole ${symbol}`); throw new Error("Only the last days came"); } }), 1);
  assert.equal(barsOf("C7").length, 1, "what was there stays");
  assert.equal(await wholeOf({}), 1);
  isRight("C7");
  assert.equal(barsOf("C8").length, 1, "this one is new");
});
