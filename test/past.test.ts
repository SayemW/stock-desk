import assert from "node:assert/strict";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import type { Bar, Period, SymbolInfo } from "../src/shared/types.ts";

process.env.DATA_DIR = mkdtempSync(join(tmpdir(), "desk-past-"));
process.env.BULK = "0";
const { cached, db } = await import("../src/server/db.ts");
await import("../src/server/owners.ts"); // makes the tables the measures read
const { asVisitor } = await import("../src/server/limits.ts");
const { Limited } = await import("../src/server/fetch.ts");
const { onPastDay } = await import("../src/server/past-routes.ts");
const { sessionBy } = await import("../src/server/past.ts");
const { MEASURES } = await import("../src/shared/measures.ts");

const LENGTH = 505, PAST = 400;
const NOW = Date.now();
const time = (i: number) => new Date(NOW - (LENGTH - 1 - i) * 86_400_000).toISOString().slice(0, 10);
const DAY = time(PAST);
const bars = (growth: number): Bar[] => Array.from({ length: LENGTH }, (_, i) => {
  const close = 50 * (1 + growth) ** i;
  return { time: time(i), open: close, high: close * 1.01, low: close * 0.99, close, volume: 1_000_000 + (i % 7) * 50_000 };
});
const quarter = (end: number, out: number, eps: number): Period => ({
  start: "", end: time(end), eps, sales: 100 * eps, epsChange: 10 * eps, salesChange: 10 * eps, margin: 5, epsDerived: false, salesDerived: false, announced: time(out),
});
const NAMES = ["AAA", "BBB", "CCC", "DDD"];

await cached("symbols:3", 0, async () => NAMES.map((symbol): SymbolInfo => ({ symbol, name: `${symbol} Inc.`, exchange: "NYSE" })));
await cached("history:2:^GSPC", 0, async () => ({ symbol: "^GSPC", bars: bars(0.0005), splits: [], firstTradeDate: null, fetchedAt: "" }));
NAMES.forEach((symbol, i) => {
  db.prepare("INSERT INTO prices (symbol, outcome, bars, fetched_at, splits, dividends) VALUES (?, 'ok', ?, 0, '[]', ?)")
    .run(symbol, JSON.stringify(bars(0.001 * (i + 1))), JSON.stringify([{ date: time(300), amount: 1 }]));
  const quarters = [quarter(30, 50, 1), quarter(120, 140, 2), quarter(210, 230, 3), quarter(300, 320, 4)];
  db.prepare("INSERT INTO companies VALUES (?, 'ok', ?, ?, 0)").run(symbol, `5 0001-26-1 ${time(320)} []`, JSON.stringify({
    symbol, sic: "3674", industry: "Chips", quarters, years: [], shares: 5e6, counts: [{ from: time(330), shares: 4e6 }],
    annual: { netIncome: null, grossProfit: null, operatingIncome: null, equity: null, operatingCashFlow: null, longTermDebt: null },
  }));
});

interface Answer {
  date: string; ratings: Record<string, { months12: number }>; rows: unknown[]; values: Record<string, number | null>;
}
const ask = (name: string, arg?: string, day = DAY, sent: unknown = null) =>
  onPastDay({ name, arg, day, body: async () => sent }) as Promise<Answer>;
const ids = MEASURES.map((m) => m.id);
const everything = async () => {
  // Two days are kept, so asking about two others in between makes this one worked out anew.
  for (const other of [300, 301]) await ask("ratings", undefined, time(other));
  const [ratings, table, screen, report, one] = [await ask("ratings"), await ask("values", undefined, DAY, { symbols: NAMES, ids }),
    await ask("screen", undefined, DAY, { rules: [{ measure: "price", min: 1 }], columns: ids }), await ask("reports", "just-reported"), await ask("values", "BBB")];
  return { ratings, table: table.rows, screen: screen.rows, report: report.rows, one: one.values };
};

test("a past day shows the prices, figures and share count of then", async () => {
  const { ratings, one, report } = await everything();
  assert.equal(ratings.date, DAY);
  assert.ok(ratings.ratings.DDD!.months12 > ratings.ratings.AAA!.months12);
  assert.ok(Math.abs(one.price! - 50 * 1.002 ** PAST) < 1e-9);
  assert.equal(one.epsChange0, 40);
  assert.equal(one.shares, 4e6);
  assert.equal(one.strength12, ratings.ratings.BBB!.months12);
  assert.deepEqual([one.combined, one.earnings, one.groupRank, one.funds], [null, null, null, null]);
  assert.deepEqual(report, []);
});

test("nothing that came later changes what a past day shows", async () => {
  const before = await everything();
  for (const row of db.prepare("SELECT symbol, bars FROM prices").all()) {
    const all = JSON.parse(String(row.bars)) as Bar[];
    const changed = all.map((b, i) => (i <= PAST ? b : { ...b, high: 9999, low: 1, close: i % 2 ? 9000 : 2, volume: 9e9 }));
    db.prepare("UPDATE prices SET bars = ?, dividends = ? WHERE symbol = ?")
      .run(JSON.stringify(changed), JSON.stringify([{ date: time(300), amount: 1 }, { date: time(PAST + 1), amount: 40 }]), String(row.symbol));
  }
  for (const row of db.prepare("SELECT symbol, data FROM companies").all()) {
    const company = JSON.parse(String(row.data));
    company.quarters.push(quarter(395, PAST + 1, 99));
    company.counts.push({ from: time(PAST + 1), shares: 9e9 });
    Object.assign(company, { shares: 9e9, trailing: { eps: { end: time(395), now: 9, then: 1, years: 3 }, sales: null } });
    db.prepare("UPDATE companies SET data = ?, filed = ? WHERE symbol = ?").run(JSON.stringify(company), `5 0001-26-2 ${time(PAST + 1)} []`, String(row.symbol));
  }
  assert.deepEqual(await everything(), before);
});

test("a day left before it's worked out gives up, and the one asked for last is answered", async () => {
  const days = [time(300), time(310), time(320), DAY].map((day) => ask("ratings", undefined, day).then((r) => r.date, (e: Error) => e.message));
  const answers = await Promise.all(days);
  assert.equal(answers[3], DAY);
  assert.deepEqual(new Set(answers.slice(0, 3)), new Set(["Another day was asked for meanwhile"]));
  // The same day asked for twice at once is one pass, and both get it.
  const [a, b] = await Promise.all([ask("ratings", undefined, time(300)), ask("ratings", undefined, time(300))]);
  assert.equal(a, b);
});

const askAs = (name: string, day: number) => asVisitor(["same address", name], () => ask("ratings", undefined, time(day)));

test("nobody pushes out the day another visitor waits for", async () => {
  const days = await Promise.all([330, 331, 332].map((day) => askAs(`person ${day}`, day)));
  assert.deepEqual(days.map((r) => r.date), [330, 331, 332].map(time));
  // The last two are still there, the first is worked out anew.
  assert.equal(await askAs("person 9", 332), days[2]);
  assert.equal(await askAs("person 9", 331), days[1]);
  assert.notEqual(await askAs("person 9", 330), days[0]);
});

test("a day that one visitor leaves is still worked out for another who waits for it", async () => {
  const leaves = askAs("a", 340), stays = askAs("b", 340);
  await new Promise(setImmediate);
  const [first, second, next] = await Promise.all([leaves, stays, askAs("a", 341)]);
  assert.deepEqual([first.date, second.date, next.date], [time(340), time(340), time(341)]);
});

test("a visitor has one day in the making, and all of them together only a few", async () => {
  // Quick steps of one visitor are never too many.
  const steps = await Promise.allSettled(Array.from({ length: 12 }, (_, i) => askAs("a", 350 + i)));
  assert.equal(steps.at(-1)!.status, "fulfilled");
  assert.ok(steps.every((s) => s.status === "fulfilled" || (s.reason as { status: number }).status === 409));
  const crowd = await Promise.allSettled(Array.from({ length: 7 }, (_, i) => askAs(`person ${i}`, 370 + i)));
  assert.deepEqual(crowd.map((c) => c.status), [...Array(5).fill("fulfilled"), "rejected", "rejected"]);
  const refused = crowd.at(-1) as PromiseRejectedResult;
  assert.ok(refused.reason instanceof Limited && refused.reason.status === 503 && refused.reason.seconds > 0);
  // Whoever was refused is let in once there's room.
  assert.equal((await askAs("person 6", 376)).date, time(376));
});

test("the day asked for becomes the session by it, within the last year", () => {
  const sessions = Array.from({ length: 300 }, (_, i) => new Date(Date.UTC(2025, 0, 1 + 2 * i)).toISOString().slice(0, 10));
  const at = sessions[260]!, dayAfter = new Date(Date.parse(at) + 86_400_000).toISOString().slice(0, 10);
  assert.deepEqual(sessionBy(dayAfter, sessions), { day: at, before: sessions[259], after: sessions[261], first: sessions[252], last: sessions[298] });
  assert.equal(sessionBy("2030-01-01", sessions).after, null);
  assert.equal(sessionBy(sessions[252]!, sessions).before, null);
  assert.throws(() => sessionBy(sessions[251]!, sessions), /can't be shown/);
  assert.throws(() => sessionBy(at, sessions.slice(0, 200)), /enough prices/);
  // The index goes back decades, the stocks two years.
  const long = Array.from({ length: 5000 }, (_, i) => new Date(NOW - (4999 - i) * 86_400_000).toISOString().slice(0, 10));
  assert.equal(sessionBy(long.at(-2)!, long).first, long[5000 - 505 + 252]);
});

test("what can't be shown for a past day is refused, never answered with today's", async () => {
  await assert.rejects(ask("company-ratings"), /past day/);
  await assert.rejects(ask("news", "AAA"), /past day/);
  await assert.rejects(ask("ratings", undefined, "yesterday"), /Not a day/);
  await assert.rejects(ask("ratings", undefined, "2020-01-01"), /can't be shown/);
});
