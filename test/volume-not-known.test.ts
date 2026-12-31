// A volume of -1 stands for "not known". It mustn't slip into a sum, nor come out of a split as another number: a wrong
// average is one that nobody sees. Each place that adds volumes up or puts them on other shares is walked through here, by a
// day that would tell: flat, so that a 0 there would say that nobody traded.
import assert from "node:assert/strict";
import { test } from "node:test";
import { findBases } from "../src/shared/bases.ts";
import { corrected } from "../src/shared/corrections.ts";
import { daysBefore, fullDayValues } from "../src/shared/full-day.ts";
import { storedDays } from "../src/shared/lost-day.ts";
import { sellingDays } from "../src/shared/market.ts";
import { pack } from "../src/shared/measures.ts";
import { withOlder } from "../src/shared/older.ts";
import { volumePressure } from "../src/shared/pressure.ts";
import { judge } from "../src/shared/report-builder.ts";
import { aggregate, averageVolume, priceFigures } from "../src/shared/series.ts";
import { repairSplits } from "../src/shared/split-repair.ts";
import { onDays } from "../src/shared/strength.ts";
import type { Bar, History, SymbolInfo } from "../src/shared/types.ts";
import { hasVolume, NOT_KNOWN, shares, wholeShares } from "../src/shared/volume.ts";

const { db } = await import("../src/server/db.ts");
await import("../src/server/companies.ts");
const { downloadShareCounts } = await import("../src/server/share-counts.ts");
const { takeEvening } = await import("../src/server/evening.ts");
const { repaired } = await import("../src/server/yahoo.ts");

const COUNT = 120, OPEN = COUNT - 6, SESSION = "2026-12-23";
const dayAt = (i: number) => new Date(Date.parse(SESSION) - (COUNT - 1 - i) * 86_400_000).toISOString().slice(0, 10);
/** All alike, each with a volume of 500, but for the day `OPEN`, which is flat and whose volume is `volume`. */
const days = (volume: number, price = 100): Bar[] => Array.from({ length: COUNT }, (_, i) => {
  const close = price * (1 + (i % 2) / 50), isFlat = i === OPEN;
  return { time: dayAt(i), open: close, high: isFlat ? close : close * 1.01, low: isFlat ? close : close * 0.99, close, volume: isFlat ? volume : 500 };
});
const open = days(NOT_KNOWN), whole = days(500);
const history = (bars: Bar[], splits: History["splits"] = []): History => ({ symbol: "X", bars, splits, dividends: [], firstTradeDate: null, fetchedAt: "" });
const atOpen = (bars: readonly Bar[]) => bars.find((b) => b.time === dayAt(OPEN))!.volume;

test("no sum over volumes takes it in: the averages are exactly those of the other days", () => {
  assert.equal(averageVolume(open, 50).at(-1), 500);
  const s = pack(open), before = daysBefore(s, COUNT - 2)!, figures = fullDayValues(before, open.at(-1)!);
  assert.deepEqual([before.fifty!.average, before.fifty!.volume, figures.avgVolume, figures.volumeVsAverage], [500, 500 * 49, 500, 0]);
  // Without this one, as many of the days rise as fall.
  assert.deepEqual([before.fifty!.up, before.fifty!.down], [500 * 24.5, 500 * 24.5]);
  assert.equal(priceFigures(open).volumeVsAverage, 0);
  const weeks = aggregate(open, "W"), unknown = weeks.filter((b) => !hasVolume(b));
  assert.deepEqual([unknown.length, unknown[0]!.volume, weeks.filter((b) => b.volume > 0 && b.volume % 500).length], [1, NOT_KNOWN, 0]);
  assert.ok(Number.isNaN(onDays(open, new Map(open.map((b, i) => [b.time, i])))!.volume[OPEN]));
  assert.deepEqual(findBases(open), findBases(whole));
  assert.ok(Math.abs(volumePressure(open)!.score - volumePressure(whole)!.score) < 0.1);
  assert.deepEqual(judge("X", "X", open), judge("X", "X", whole));
  assert.equal(sellingDays(open).includes(dayAt(OPEN)), false);
  assert.ok(!sellingDays(open).includes(dayAt(OPEN + 1)), "nor does the day after look heavy beside it");
  assert.equal(shares(NOT_KNOWN), 0);
});

test("nor does the average that a count of shares is held against", async () => {
  // 500 a day is more than 499 shares, and an average with the day as 0 or -1 wouldn't be.
  db.prepare("INSERT INTO companies (symbol, outcome, filed, data, checked_at) VALUES ('X', 'ok', 'x', ?, 1)").run(JSON.stringify({ symbol: "X", shares: null, quarters: [], years: [] }));
  db.prepare("INSERT INTO prices (symbol, outcome, bars, fetched_at) VALUES ('X', 'ok', ?, 1)").run(JSON.stringify(open));
  const listed: SymbolInfo = { symbol: "X", name: "X", exchange: "NYSE" };
  await downloadShareCounts([listed], { fetch: async () => ({ shares: 499, day: dayAt(10), currency: "USD" }) });
  assert.equal(db.prepare("SELECT why FROM share_counts WHERE symbol = 'X'").get()?.why, "more traded in a day");
});

test("on other shares it stays what it is, whatever the ratio", () => {
  for (const ratio of [0.05, 0.1, 0.5, 2, 4, 20]) {
    assert.equal(wholeShares(NOT_KNOWN * ratio), NOT_KNOWN);
    const last = open.length - 1, date = open[last]!.time, { close } = open[last - 1]!;
    // The latest day alone is on the new shares: as our own table has it, and as a split that Yahoo lists puts it right.
    const split = open.with(last, { ...open[last]!, open: close / ratio, high: close / ratio, low: close / ratio, close: close / ratio, volume: 500 * ratio });
    const byTable = corrected(history(split), [{ symbol: "X", date, ratio, jump: 1 / ratio }]).bars, listed = repairSplits(split, [{ date, ratio }]).bars;
    for (const [bars, how] of [[byTable, "corrected"], [listed, "repaired"]] as const) {
      assert.deepEqual([atOpen(bars), bars[0]!.volume], [NOT_KNOWN, 500 * ratio], `${how}, ${ratio}`);
    }
    // A stored day that Yahoo has lost since, and older days before newer ones.
    const now = whole.filter((b) => b.time !== dayAt(OPEN)).map((b) => ({ ...b, close: b.close / ratio }));
    const [stored] = storedDays(history(now, [{ date, ratio }]), [dayAt(OPEN)], open);
    assert.deepEqual([stored!.volume, stored!.close], [NOT_KNOWN, Math.round(open[OPEN]!.close / ratio * 1e4) / 1e4], `stored, ${ratio}`);
    const newer = open.slice(-3).map((b) => ({ ...b, open: b.open / ratio, high: b.high / ratio, low: b.low / ratio, close: b.close / ratio }));
    const joined = withOlder(history(newer), history(open)).bars;
    assert.deepEqual([joined.length, atOpen(joined), joined[0]!.volume], [COUNT, NOT_KNOWN, 500 * ratio], `older, ${ratio}`);
  }
});

test("an evening that finds a split doesn't take the stored one for a volume", async () => {
  for (const ratio of [0.1, 4]) {
    // Yahoo has lost the day's volume since. The stored day has none either, so nothing is there to put in its place.
    const now = days(NOT_KNOWN, 100 / ratio), splits = [{ date: dayAt(OPEN + 2), ratio }];
    const kept = new Map([["X", { bars: open.slice(0, -1), splits: [], dividends: [], firstTrade: null, whole: dayAt(1) }]]);
    const { whole: got } = await takeEvening(["X"], SESSION, kept, "again", { month: async () => ({ spark: { result: [] } }), five: async () => ({ chart: { result: [] } }), whole: async () => history(now, splits), putRight: async (raw) => repaired(raw) });
    assert.equal(got.get("X")!.bars.find((b) => b.time === dayAt(OPEN))!.volume, NOT_KNOWN);
  }
});
