// The lean evening against a Yahoo with made-up stocks, of which something is wrong: each has to come right by itself.
import assert from "node:assert/strict";
import { beforeEach, test } from "node:test";
import { barsOf } from "../src/server/bulk.ts";
import { db } from "../src/server/db.ts";
import { takeAll, takeEvening, type Source } from "../src/server/evening.ts";
import { HttpError } from "../src/server/fetch.ts";
import { repaired } from "../src/server/yahoo.ts";
import type { BesideAnswer } from "../src/shared/beside.ts";
import { sessionBefore } from "../src/shared/calendar.ts";
import type { RawStock } from "../src/shared/kept.ts";
import type { SparkAnswer } from "../src/shared/spark.ts";
import type { Bar, History, Split } from "../src/shared/types.ts";

const SESSION = "2026-12-23", DAYS = [SESSION];
while (DAYS.length < 60) DAYS.unshift(sessionBefore(DAYS[0]!));
const before = DAYS.at(-2)!, lost = DAYS.at(-3)!;

/** Yahoo's side: what it has of each stock, the last session included. */
let yahoo: Map<string, { bars: Bar[]; splits: Split[] }>;
let asked: { months: number; fives: number; whole: string[] };
const seconds = (day: string) => Date.parse(`${day}T14:30:00Z`) / 1000;
const source: Source = {
  month(symbols) {
    asked.months++;
    return Promise.resolve({ spark: { result: symbols.flatMap((symbol) => {
      const { bars } = yahoo.get(symbol) ?? { bars: [] }, some = bars.slice(-22), last = bars.at(-1);
      return last ? [{ symbol, response: [{
        meta: { regularMarketVolume: last.volume, regularMarketDayHigh: last.high, regularMarketDayLow: last.low, regularMarketTime: seconds(last.time),
          // It last traded hours before the bell, as many small ones do.
          currentTradingPeriod: { regular: { end: seconds(last.time) + 6.5 * 3600 } } },
        timestamp: some.map((b) => seconds(b.time)), indicators: { quote: [{ close: some.map((b) => b.close) }] },
      }] }] : [];
    }) } } satisfies SparkAnswer);
  },
  five(symbols) {
    asked.fives++;
    const days = DAYS.slice(-5);
    return Promise.resolve({ chart: { result: [{ timestamp: days.map(seconds), comparisons: symbols.slice(0, 5).map((symbol) => {
      const all = yahoo.get(symbol)?.bars ?? [], of = (key: "open" | "high" | "low" | "close") => days.map((day) => all.find((b) => b.time === day)?.[key] ?? null);
      return { symbol, open: of("open"), high: of("high"), low: of("low"), close: of("close") };
    }) }] } } satisfies BesideAnswer);
  },
  whole(symbol) {
    asked.whole.push(symbol);
    const has = yahoo.get(symbol);
    if (!has) return Promise.reject(new Error("Yahoo answered 500"));
    return Promise.resolve({ symbol, ...structuredClone(has), dividends: [], firstTradeDate: DAYS[0]!, fetchedAt: "" } satisfies History);
  },
  putRight: (raw) => Promise.resolve(repaired(raw)),
};

const bars = (price: number): Bar[] => DAYS.map((time, i) => ({ time, open: price + i / 100, high: price + 3, low: price - 1, close: price + i / 50, volume: 1000 + i }));
const names = Array.from({ length: 100 }, (_, i) => `S${String.fromCharCode(65 + Math.floor(i / 26), 65 + (i % 26))}`);
/** As the evening before left it: each stock whole on another day, so that five are in their turn. */
const keptOf = (symbols = names) => new Map(symbols.map((s, i): [string, RawStock] => {
  const { bars: all, splits } = yahoo.get(s)!;
  return [s, { bars: all.slice(0, -1), splits, dividends: [], firstTrade: DAYS[0]!, whole: DAYS[30 + (i % 20)]! }];
}));
const change = (symbol: string, how: (all: Bar[]) => Bar[], splits: Split[] = []) => yahoo.set(symbol, { bars: how(yahoo.get(symbol)!.bars), splits });

beforeEach((t) => {
  db.exec("DELETE FROM prices");
  yahoo = new Map(names.map((s, i) => [s, { bars: bars(20 + i), splits: [] }]));
  asked = { months: 0, fives: 0, whole: [] };
  (t as unknown as { mock?: { method(on: object, name: string, by: () => void): void } }).mock?.method(console, "log", () => {});
});

test("minutes after the bell nobody's turn comes, and where many would have to be fetched whole there's no round", async () => {
  const { whole, changed } = await takeEvening(names, SESSION, keptOf(), "first", source);
  assert.deepEqual([asked.whole, whole.size, changed.size], [[], 0, 100]);
  const [now, then] = barsOf(names[0]!).toReversed();
  assert.deepEqual([now, then], [yahoo.get(names[0]!)!.bars.at(-1)!, yahoo.get(names[0]!)!.bars.at(-2)!]);
  // None of the closes agree with what is kept, as if it were another day's.
  const many = Array.from({ length: 1000 }, (_, i) => `T${i}`), kept = new Map(many.map((s) => [s, keptOf().get(names[0]!)!]));
  for (const s of many) yahoo.set(s, { bars: bars(500), splits: [] });
  asked.whole = [];
  await assert.rejects(takeEvening(many, SESSION, kept, "first", source), /1000 stocks would have to be fetched whole, too many for minutes after the bell: 1000 /);
  assert.deepEqual(asked.whole, []);
});

test("minutes after the bell the closes that still move are the later ones at the end, for a stock fetched whole too", async () => {
  const kept = keptOf(), early = new Map(yahoo), [short, alone, still] = [names[3]!, names[4]!, names[5]!];
  kept.delete(alone);
  // The closing auction comes in while the opens are asked for.
  const auction = () => { for (const s of [short, alone]) change(s, (all) => all.with(-1, { ...early.get(s)!.bars.at(-1)!, close: early.get(s)!.bars.at(-1)!.close + 0.5, volume: 9000 })); };
  const { whole, changed } = await takeEvening(names, SESSION, kept, "first", { ...source, five: (some) => { const answer = source.five(some); auction(); return answer; } });
  assert.deepEqual([asked.whole, [...whole.keys()], changed.size], [[alone, alone], [alone], 99]);
  for (const s of [short, alone, still]) assert.deepEqual(barsOf(s).at(-1), yahoo.get(s)!.bars.at(-1), s);
  // An evening's prices are settled, so it asks once.
  asked.months = 0;
  await takeEvening(names, SESSION, keptOf(), "evening", source);
  assert.equal(asked.months, 5);
});

test("an open is had where the close moved between the two questions, but not where the two may be on other shares", async () => {
  const [moved, split] = [names[3]!, names[4]!], last = (s: string) => yahoo.get(s)!.bars.at(-1)!, open = last(moved).open;
  let isAsked = false;
  await takeEvening(names, SESSION, keptOf(), "first", { ...source, five: (some) => {
    if (!isAsked) {
      change(moved, (all) => all.with(-1, { ...last(moved), close: last(moved).close * 1.02 }));
      change(split, (all) => all.with(-1, { ...last(split), open: last(split).open / 1.05, close: last(split).close / 1.05 }));
    }
    isAsked = true;
    return source.five(some);
  } });
  assert.deepEqual([barsOf(moved).at(-1)!.open, barsOf(moved).at(-1)!.close], [open, last(moved).close]);
  assert.equal(barsOf(split).at(-1)!.open, 0);
});

test("the closes are asked for once more 20 minutes after the bell, or at once where it's later already", async (t) => {
  const waited: number[] = [], wait = async (after: string) => {
    t.mock.timers.enable({ apis: ["Date"], now: Date.parse(`${SESSION}T${after}Z`) });
    await takeEvening(names, SESSION, keptOf(), "first", source);
    t.mock.timers.reset();
  };
  t.mock.method(globalThis, "setTimeout", (then: () => void, ms: number) => (waited.push(ms), setImmediate(then)));
  await wait("21:14:00");
  await wait("21:22:00");
  assert.deepEqual(waited, [6 * 60_000]);
});

test("where Yahoo refuses to be asked once more, the first round goes on with the closes that it has", async (t) => {
  // It waits a minute before it asks again.
  t.mock.method(globalThis, "setTimeout", (then: () => void) => setImmediate(then));
  const early = new Map(yahoo);
  let refuses = false;
  const refused = () => Promise.reject(new HttpError(429, "too many"));
  const { changed } = await takeEvening(names, SESSION, keptOf(), "first", { ...source, month: (some) => {
    const answer = refuses ? refused() : source.month(some);
    // Only the first look at all of them is answered.
    refuses ||= asked.months === 5;
    return answer;
  } });
  assert.deepEqual([asked.months, asked.whole, changed.size], [5, [], 100]);
  for (const s of names) assert.deepEqual(barsOf(s).at(-1), early.get(s)!.bars.at(-1), s);
  // The same for one fetched whole, whose close had moved by the end.
  const kept = keptOf(), symbol = names[4]!, had = early.get(symbol)!.bars.at(-1)!;
  kept.delete(symbol);
  refuses = false;
  const { whole } = await takeEvening(names, SESSION, kept, "first", {
    ...source, whole: (s, stored) => (refuses ? Promise.reject(new Error("Yahoo answered 500")) : source.whole(s, stored)),
    five: (some) => { const answer = source.five(some); refuses = true; change(symbol, () => early.get(symbol)!.bars.with(-1, { ...had, close: had.close + 0.5 })); return answer; },
  });
  assert.equal(whole.get(symbol)!.bars.at(-1)!.close, had.close);
  assert.equal(barsOf(symbol).at(-1)!.close, had.close);
});

test("an ordinary evening: a day for each stock by a few questions, and a twentieth whole", async () => {
  const { whole, changed } = await takeEvening(names, SESSION, keptOf(), "evening", source);
  assert.deepEqual([asked.months, asked.fives, asked.whole.length, whole.size, changed.size], [5, 19, 5, 5, 95]);
  const one = [...changed.keys()][0]!;
  assert.deepEqual(changed.get(one), [yahoo.get(one)!.bars.at(-1)!]);
  for (const s of names) assert.deepEqual(barsOf(s), yahoo.get(s)!.bars, s);
});

test("without a history every stock is fetched whole, the long way", async () => {
  const { whole, changed } = await takeEvening(names, SESSION, new Map(), "evening", source);
  assert.deepEqual([asked.months, whole.size, changed.size], [0, 100, 0]);
  assert.deepEqual(barsOf("SAA"), yahoo.get("SAA")!.bars);
  assert.equal(whole.get("SAA")!.whole, SESSION);
});

test("a day that Yahoo has lost stays, for a stock whole too, and nobody is asked for it", async () => {
  const kept = keptOf();
  for (const s of names) change(s, (all) => all.filter((b) => b.time !== lost));
  const { whole, changed } = await takeEvening(names, SESSION, kept, "evening", { ...source, whole: async (symbol, stored) => {
    // As withLostDays does it.
    const got = await source.whole(symbol, stored), day = stored!.bars.find((b) => b.time === lost)!;
    return { ...got, bars: [...got.bars, day].sort((a, b) => a.time.localeCompare(b.time)) };
  } });
  assert.deepEqual([whole.size, changed.size], [5, 95]);
  for (const s of names) assert.equal(barsOf(s).at(-3)!.time, lost);
});

test("a wrong old close, a split, a left out day, a new stock and one without an answer come right", async () => {
  const kept = keptOf(), day = (s: string, time: string) => barsOf(s).find((b) => b.time === time);
  const wrong = kept.get("SBA")!;
  kept.set("SBA", { ...wrong, bars: wrong.bars.with(-4, { ...wrong.bars.at(-4)!, close: 1 }) });
  // Two for one this morning, while the day before is lost at Yahoo and put together from its hours: without a volume.
  change("SBB", (all) => all.map((b) => ({ ...b, open: b.open / 2, high: b.high / 2, low: b.low / 2, close: b.close / 2, volume: b.time === lost ? 0 : b.volume * 2 })), [{ date: SESSION, ratio: 2 }]);
  const late = kept.get("SBC")!;
  kept.set("SBC", { ...late, bars: late.bars.slice(0, -1) });
  kept.delete("SBD");
  const gone = yahoo.get("SBE")!;
  yahoo.delete("SBE");
  const { whole, changed } = await takeEvening(names, SESSION, kept, "evening", source);
  for (const s of ["SBA", "SBB", "SBC", "SBD"]) assert.ok(whole.has(s) && !changed.has(s), s);
  assert.equal(day("SBA", DAYS.at(-5)!)!.close, yahoo.get("SBA")!.bars.at(-5)!.close);
  assert.deepEqual([day("SBB", lost)!.volume, day("SBB", lost)!.close], [2 * keptOf(["SBC"]).get("SBC")!.bars.at(-2)!.volume, yahoo.get("SBB")!.bars.at(-3)!.close], "the kept volume, on the new shares");
  assert.equal(day("SBC", before)!.close, yahoo.get("SBC")!.bars.at(-2)!.close);
  // Neither answer came: it goes on with what there was.
  assert.ok(!whole.has("SBE"));
  assert.deepEqual(barsOf("SBE"), gone.bars.slice(0, -1));
});

test("a stock that didn't trade gets no day, and one that jumped is asked for whole", async () => {
  const kept = keptOf();
  change("SBA", (all) => all.slice(0, -1));
  change("SBB", (all) => all.with(-1, { ...all.at(-1)!, high: 200, close: 190 }));
  // No stock can have had such a day: it isn't kept, and the stock is looked at whole.
  change("SBC", (all) => all.with(-1, { ...all.at(-1)!, low: 0 }));
  const { whole, changed } = await takeEvening(names, SESSION, kept, "evening", source);
  assert.deepEqual([whole.get("SBC")!.bars.at(-1)!.time, barsOf("SBC").at(-1)!.time], [before, before]);
  assert.deepEqual(changed.get("SBA"), []);
  assert.equal(barsOf("SBA").at(-1)!.time, before);
  assert.ok(whole.has("SBB"));
});

test("a stock of which the answer's head is still about an earlier day is fetched whole, and doesn't get that day's volume", async () => {
  const symbol = names[7]!, head = yahoo.get(symbol)!.bars.at(-2)!;
  const late: Source = { ...source, async month(symbols) {
    const answer = await source.month(symbols), its = answer.spark.result!.find((r) => r.symbol === symbol);
    if (its) Object.assign(its.response![0]!.meta, { regularMarketTime: seconds(head.time), regularMarketVolume: 14_000_000 });
    return answer;
  } };
  const { whole, changed } = await takeEvening(names, SESSION, keptOf(), "first", late);
  assert.deepEqual([asked.whole, whole.size, changed.size], [[symbol], 1, 99]);
  assert.deepEqual(barsOf(symbol).at(-1), yahoo.get(symbol)!.bars.at(-1));
});

test("where many of the round had other closes, all are fetched whole the same evening", async () => {
  const more = Array.from({ length: 200 }, (_, i) => `T${String.fromCharCode(65 + Math.floor(i / 26), 65 + (i % 26))}`);
  for (const s of more) yahoo.set(s, { bars: bars(50), splits: [] });
  const kept = keptOf(more);
  // Older than the month that is compared each evening.
  for (const s of more) change(s, (all) => all.with(5, { ...all[5]!, low: 39, close: 40 }));
  const { whole, changed } = await takeEvening(more, SESSION, kept, "evening", source);
  assert.deepEqual([whole.size, changed.size], [200, 0]);
  assert.ok(more.every((s) => barsOf(s)[5]!.close === 40));
});

test("the second stage takes the evening's prices out of the history, and asks only for what it lacks", async () => {
  await takeEvening(names, SESSION, keptOf(), "evening", source);
  const first = names.map((s) => barsOf(s)), kept = new Map([...keptOf()].map(([s, k]) => [s, { ...k, bars: yahoo.get(s)!.bars }]));
  kept.delete("SAA");
  db.exec("DELETE FROM prices");
  asked = { months: 0, fives: 0, whole: [] };
  const { whole, changed } = await takeEvening(names, SESSION, kept, "again", source);
  assert.deepEqual([asked, [...whole.keys()], changed.size], [{ months: 0, fives: 0, whole: ["SAA"] }, ["SAA"], 0]);
  assert.deepEqual(names.map((s) => barsOf(s)), first);
});

test("a close outside the day's range, as Yahoo gives some on the evening itself, is kept, and the stock is the next one in turn", async () => {
  const kept = keptOf(), last = yahoo.get("SBA")!.bars.at(-1)!;
  change("SBA", (all) => all.with(-1, { ...last, low: last.close * 1.02 }));
  // This far off it isn't that day's price.
  change("SBB", (all) => all.with(-1, { ...all.at(-1)!, low: all.at(-1)!.close * 1.2, high: all.at(-1)!.close * 1.3 }));
  const { whole } = await takeEvening(names, SESSION, kept, "evening", source);
  assert.deepEqual(whole.get("SBA")!.bars.at(-1), { ...last, low: Math.min(last.open, last.close) });
  assert.ok(whole.get("SBA")!.whole < DAYS[0]!);
  assert.equal(whole.get("SBB")!.bars.at(-1)!.time, before);
});

test("an open that isn't surely that day's stays unknown, and the evening goes on without opens where Yahoo refuses; the log names those without", async (t) => {
  const lines: string[] = [], said = () => lines.splice(0).find((line) => line.startsWith("Opens: "));
  t.mock.method(console, "log", (line: string) => { lines.push(line); });
  const other: Source = { ...source, five: async (symbols) => {
    const answer = await source.five(symbols), result = answer.chart.result![0]!;
    // Another close than the short answer's, so not the same day's; an open far outside of the range, and one a bit; one left out.
    for (const c of result.comparisons!) {
      if (c.symbol === "SBC") c.close = c.close!.map((x) => x! * 1.05);
      if (c.symbol === "SBD") c.open = c.open!.map((x) => x! * 2);
      if (c.symbol === "SBB") c.open = c.high!.map((x) => x! * 1.01);
      if (c.symbol === "SBE") c.open = c.open!.map(() => null);
    }
    return answer;
  } };
  const kept = keptOf(), { changed } = await takeEvening(names, SESSION, kept, "evening", other), openOf = (s: string) => changed.get(s)!.at(-1)!.open;
  assert.deepEqual(["SBC", "SBD", "SBE"].map(openOf), [null, null, null]);
  assert.match(said()!, /^Opens: 92 of 95; none for SBC, SBD, SBE$/);
  const wide = changed.get("SBB")!.at(-1)!;
  assert.ok(wide.open! > yahoo.get("SBB")!.bars.at(-1)!.high && wide.high === wide.open);
  let times = 0;
  const refused = await takeEvening(names, SESSION, kept, "evening", { ...source, five: () => (times++, Promise.reject(new HttpError(429, "too many"))) });
  assert.deepEqual([times, refused.changed.size], [1, 95]);
  assert.match(said()!, /^Opens: 0 of 95; none for (S[A-Z]{2}, ){19}S[A-Z]{2} and 75 more; no more were asked for: too many$/);
  assert.ok([...refused.changed.values()].every(([day]) => day!.open === null));
});

test("an old day with its close outside the range, which Yahoo leaves so, puts no stock first in turn", async () => {
  const kept = keptOf();
  kept.delete("SBA");
  change("SBA", (all) => all.with(5, { ...all[5]!, low: all[5]!.close * 1.02 }));
  const { whole } = await takeEvening(names, SESSION, kept, "evening", source);
  assert.equal(whole.get("SBA")!.whole, SESSION);
});

test("a stock whose next dividend is due is fetched whole, as the short answer names none", async () => {
  const kept = keptOf(), paid = ["2026-03-23", "2026-06-23", "2026-09-22"].map((date) => ({ date, amount: 0.5 }));
  kept.set("SBC", { ...kept.get("SBC")!, dividends: paid });
  kept.set("SBD", { ...kept.get("SBD")!, dividends: paid.map(({ amount }, i) => ({ amount, date: ["2026-05-10", "2026-08-10", "2026-11-10"][i]! })) });
  const { whole, changed } = await takeEvening(names, SESSION, kept, "evening", source);
  assert.ok(whole.has("SBC") && !whole.has("SBD") && changed.has("SBD"));
});

test("a night made while the next session trades has its own day all the same", async () => {
  const kept = keptOf();
  for (const s of names) change(s, (all) => [...all, { ...all.at(-1)!, time: "2026-12-24", close: all.at(-1)!.close + 0.1 }]);
  const { whole } = await takeEvening(names, SESSION, kept, "evening", source);
  assert.equal(whole.size, names.length);
  assert.ok(names.every((s) => barsOf(s).at(-1)!.time === SESSION));
});

test("a latest close that Yahoo has only in the head of its answer is taken from there, and doesn't have all fetched whole", async () => {
  const bare = <T extends { close?: (number | null)[] }>(row: T): T => ({ ...row, close: row.close!.with(-1, null) });
  const night = (head: (s: string) => number): Source => ({
    ...source,
    month: async (symbols) => ({ spark: { result: (await source.month(symbols)).spark.result!.map(({ symbol, response }) => ({ symbol, response: response!.map((r) => ({
      ...r, meta: { ...r.meta, regularMarketPrice: head(symbol) }, indicators: { quote: r.indicators!.quote!.map(bare) },
    })) })) } }),
    five: async (symbols) => ({ chart: { result: (await source.five(symbols)).chart.result!.map((r) => ({ ...r, comparisons: r.comparisons!.map(bare) })) } }),
  });
  const closeOf = (s: string) => yahoo.get(s)!.bars.at(-1)!.close;
  const { whole, changed } = await takeEvening(names, SESSION, keptOf(), "evening", night(closeOf));
  assert.deepEqual([whole.size, changed.size], [5, 95]);
  for (const s of names) assert.deepEqual(barsOf(s), yahoo.get(s)!.bars, s);
  // One whose head can't be that day's is asked for by itself.
  const odd = await takeEvening(names, SESSION, keptOf(), "evening", night((s) => (s === "SBC" ? 2 : 1) * closeOf(s)));
  assert.ok(odd.whole.has("SBC") && !odd.whole.has("SBD"));
});

test("one that can't be had whole goes on as it was, and the log names it with the reason", async (t) => {
  const lines: string[] = [], whole: Source["whole"] = async (symbol, stored) => { if (symbol === "SBC") throw new Error("Only the days since 2026-12-22 came"); return source.whole(symbol, stored); };
  t.mock.method(console, "log", (line: string) => { lines.push(line); });
  await takeAll(names, SESSION, keptOf(), { ...source, whole });
  assert.ok(lines.includes("Not had whole: SBC (Only the days since 2026-12-22 came)"), lines.join("\n"));
  assert.ok(barsOf("SBC").length > 0);
});

test("a stock kept without its older days is fetched whole, though its last closes are right", async () => {
  const kept = keptOf(), cut = kept.get("SCA")!;
  kept.set("SCA", { ...cut, bars: cut.bars.slice(-10) });
  const { whole } = await takeEvening(names, SESSION, kept, "evening", source);
  assert.equal(whole.get("SCA")!.bars.length, 60);
  assert.deepEqual(barsOf("SCA"), yahoo.get("SCA")!.bars);
});
