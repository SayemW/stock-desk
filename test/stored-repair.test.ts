import assert from "node:assert/strict";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import type { Bar, Split } from "../src/shared/types.ts";

process.env.DATA_DIR = mkdtempSync(join(tmpdir(), "repair-"));
const { download, keptPrices } = await import("../src/server/bulk.ts");
const { CORRECTIONS } = await import("../src/shared/corrections.ts");
const { db } = await import("../src/server/db.ts");
const { repairStored } = await import("../src/server/stored-repair.ts");

/** One day after another up to 2026, the earlier at one price and the later at another. */
function bars(from: string, ...parts: [count: number, close: number, volume: number][]): Bar[] {
  let t = Date.parse(from);
  return parts.flatMap(([count, close, volume]) => Array.from({ length: count }, () => {
    const time = new Date(t).toISOString().slice(0, 10);
    t += 86_400_000;
    return { time, open: close, high: close, low: close, close, volume };
  }));
}
const store = (symbol: string, days: Bar[], splits: Split[] | null = []) => db.prepare(
  "INSERT INTO prices (symbol, outcome, bars, fetched_at, splits, dividends) VALUES (?, 'ok', ?, 5, ?, '[]')",
).run(symbol, JSON.stringify(days), splits && JSON.stringify(splits));
const closes = (symbol: string) => [...new Set((JSON.parse(String(db.prepare("SELECT bars FROM prices WHERE symbol = ?").get(symbol)!.bars)) as Bar[]).map((b) => b.close))];

test("prices stored before the rules are put right once, and only then added to", async () => {
  store("MISSED", bars("2026-01-01", [30, 2, 20_000], [20, 38, 1000]), [{ date: "2026-01-31", ratio: 0.05 }]);
  store("RIGHT", bars("2026-01-01", [30, 50, 1000]));
  store("OLDEST", bars("2026-01-01", [30, 50, 1000]), null);
  assert.equal(keptPrices("RIGHT"), null);
  assert.deepEqual(await repairStored(), ["MISSED"]);
  assert.deepEqual([closes("MISSED"), closes("RIGHT")], [[40, 38], [50]]);
  assert.equal(keptPrices("RIGHT")!.bars.length, 30);
  // Being put right doesn't make them recent.
  assert.equal(db.prepare("SELECT fetched_at FROM prices WHERE symbol = 'MISSED'").get()!.fetched_at, 5);
  assert.deepEqual(await repairStored(), []);
});

test("a correction reaches the stored prices, and days left out before it was known are asked for again", async () => {
  const [{ symbol, date, ratio, jump }, other] = [CORRECTIONS[0]!, CORRECTIONS[1]!];
  const start = new Date(Date.parse(date) - 10 * 86_400_000).toISOString().slice(0, 10);
  store(symbol, bars(start, [10, 10, 1000], [10, 10 * jump!, 1000]));
  store(other.symbol, bars(other.date, [10, 8, 1000]));
  assert.deepEqual(await repairStored(), [symbol]);
  assert.equal(closes(symbol)[0], Math.round(10 / ratio * 10_000) / 10_000);
  assert.equal(keptPrices(other.symbol), null);
  const whole = bars("2026-01-01", [30, 80, 1000]);
  await download([other.symbol], async (s) => ({ symbol: s, bars: whole, splits: [], dividends: [], firstTradeDate: null, fetchedAt: "" }));
  assert.equal(keptPrices(other.symbol)!.bars.length, 30);
});
