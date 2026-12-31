import assert from "node:assert/strict";
import { test } from "node:test";
import { judge, reportBuilder } from "../src/shared/report-builder.ts";
import type { Bar } from "../src/shared/types.ts";

/** Made-up daily bars walking in straight lines through `points`: [days to get there, price]. */
function path(from: number, ...points: [number, number][]): Bar[] {
  const closes = [from];
  for (const [days, to] of points) {
    const at = closes.at(-1)!;
    for (let i = 1; i <= days; i++) closes.push(at + ((to - at) * i) / days);
  }
  return closes.map((close, i) => ({
    time: new Date(Date.UTC(2020, 0, 1 + i)).toISOString().slice(0, 10),
    open: close, high: close + 0.2, low: close - 0.2, close, volume: 200_000,
  }));
}

const forming = () => path(60, [100, 100], [10, 92], [20, 97]);
const breaking = () => path(60, [100, 100], [10, 92], [20, 99], [1, 102]);

test("a forming base close under its buy point, and a breakout on the last day", () => {
  assert.equal(judge("A", "A Co", forming())!.report, "near-buy-point");
  assert.equal(judge("B", "B Co", breaking())!.report, "breaking-out");
  assert.equal(judge("C", "C Co", path(60, [100, 100], [10, 92], [20, 93])), null); // 7% under
  assert.equal(judge("D", "D Co", path(60, [100, 100], [10, 92], [20, 99], [1, 102], [1, 103])), null); // broke out yesterday
});

test("thin and cheap stocks are left out", () => {
  assert.equal(judge("A", "A Co", forming().map((b) => ({ ...b, volume: 50_000 }))), null);
  const cheap = forming().map((b) => ({ ...b, open: b.open / 20, high: b.high / 20, low: b.low / 20, close: b.close / 20 }));
  assert.equal(judge("A", "A Co", cheap), null);
});

test("only stocks that traded in the latest session are listed", () => {
  const builder = reportBuilder(true);
  builder.add("OLD", "Old Co", forming());
  builder.add("NEW", "New Co", breaking());
  const report = builder.finish();
  assert.deepEqual(report("near-buy-point").rows, []);
  assert.deepEqual(report("breaking-out").rows.map((r) => r.symbol), ["NEW"]);
  assert.equal(report("breaking-out").covered, 1);
});

test("new highs require a strict intraday high above the preceding 252 sessions", () => {
  const builder = reportBuilder();
  const bars = path(10, [252, 20]);
  bars.at(-1)!.close = 19;
  builder.add("HIGH", "", bars);
  builder.add("SHORT", "", bars.slice(1));
  builder.add("TIE", "", bars.with(0, { ...bars[0], high: bars.at(-1)!.high }));
  const result = builder.finish()("new-highs");
  assert.deepEqual(result.rows.map(r => r.symbol), ["HIGH"]);
  assert.equal(result.covered, 3);
});

test("volume increases use 50 prior sessions, skip flat and stale stocks, and sort descending", () => {
  const builder = reportBuilder();
  const bars = path(10, [50, 12]);
  function add(symbol: string, multiple: number, series = bars) {
    const last = series.at(-1)!;
    builder.add(symbol, "", series.with(-1, { ...last, volume: multiple * last.volume }));
  }
  add("ONE", 2);
  add("FLAT", 1);
  add("TWO", 3);
  add("SHORT", 4, bars.slice(1));
  add("OLD", 5, bars.slice(0, -1));
  const result = builder.finish()("volume-leaders");
  assert.deepEqual(result.rows.map(r => [r.symbol, r.volumeVsAverage]), [["TWO", 200], ["ONE", 100]]);
  assert.equal(result.covered, 4);
});

test("reports pick up fresh cached growth without rebuilding or retaining failed figures", async () => {
  const { mkdtempSync } = await import("node:fs");
  const { tmpdir } = await import("node:os");
  const { join } = await import("node:path");
  process.env.DATA_DIR = mkdtempSync(join(tmpdir(), "desk-report-"));
  const { buildReports, report } = await import("../src/server/reports.ts");
  const { db } = await import("../src/server/db.ts");
  db.prepare("INSERT INTO prices (symbol, outcome, bars, fetched_at) VALUES ('A','ok',?,0)").run(JSON.stringify(path(10, [252, 20])));
  await buildReports([{ symbol: "A", name: "A Co", exchange: "NYSE" }]);
  const status = { expected: 1, loaded: 1, failed: 0, noData: 0, running: false, complete: true };
  const row = () => report("new-highs", status, true, { grades: null, prices: null }).rows[0];
  assert.equal(row().epsChange, null);
  const end = new Date().toISOString().slice(0, 10);
  db.prepare("INSERT INTO companies (symbol, outcome, data, checked_at) VALUES ('A','ok',?,0)")
    .run(JSON.stringify({ quarters: [{ end, epsChange: 0, salesChange: -5 }] }));
  assert.equal(row().epsChange, 0);
  assert.equal(row().salesChange, -5);
  db.exec("UPDATE companies SET outcome='failed'");
  assert.equal(row().salesChange, null);
});

test("highs and volume leaders apply both floors, excluding today's volume from the average", () => {
  const builder = reportBuilder();
  for (const [symbol, close, volume] of [["PASS", 10, 100_000], ["LOW", 9.99, 100_000], ["THIN", 10, 99_999]] as const) {
    const bars: Bar[] = path(8, [252, 10]).map(b => ({ ...b, volume }));
    bars.at(-1)!.close = close;
    bars.at(-1)!.volume = 1_000_000;
    builder.add(symbol, symbol, bars);
  }
  const report = builder.finish();
  for (const name of ["new-highs", "volume-leaders"] as const) {
    assert.deepEqual(report(name).rows.map(r => r.symbol), ["PASS"]);
    assert.equal(report(name).covered, 3);
  }
});
