// Run separately from correctness tests: this measures the speed of the computer too.
import { TIMES } from "../../scripts/goals.ts";
import assert from "node:assert/strict";
import { availableParallelism, loadavg } from "node:os";
import { setTimeout as wait } from "node:timers/promises";
import { openBrowser } from "../../scripts/browser.ts";
import { openDesk, STOCKS } from "./desk.ts";

const stocks = [...STOCKS];
while (stocks.length < 51) {
  const symbol = "TST" + String.fromCharCode(65 + Math.floor(stocks.length / 26), 65 + stocks.length % 26);
  stocks.push({ symbol, name: symbol + " Industries", exchange: "NYSE" });
}

interface View {
  symbol: string;
  actual: string;
  chart?: number;
  figures?: number;
}

// In Chromium. Keep the original deadlines even if a busy main thread delays a key.
// StockView clears years and marks the chart waiting synchronously on every switch.
async function walk(symbols: string[]) {
  const start = performance.now();
  const results: View[] = [];
  for (const [i, symbol] of symbols.entries()) {
    const due = start + i * 200;
    await new Promise(resolve => setTimeout(resolve, Math.max(0, due - performance.now())));
    document.body.dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowDown", bubbles: true, cancelable: true }));
    const row: View = { symbol, actual: location.hash.slice(1) };
    results.push(row);
    function sample() {
      if (results.at(-1) !== row || performance.now() - due > 500) return;
      const current = location.hash === "#" + symbol;
      const chart = current && document.querySelector("#chartside:not(.waiting) #legend")?.textContent;
      const figures = current && document.querySelector("#years tbody td") && /RS Rating\s*\d/.test(document.querySelector("#ratings")?.textContent ?? "");
      // A task after the frame gives the browser a chance to paint.
      setTimeout(() => {
        if (results.at(-1) !== row) return;
        const elapsed = performance.now() - due;
        if (chart) row.chart ??= elapsed;
        if (figures) row.figures ??= elapsed;
      });
      if (!chart || !figures) requestAnimationFrame(sample);
    }
    requestAnimationFrame(sample);
  }
  await new Promise(resolve => setTimeout(resolve, 550));
  return results;
}

function report(rows: View[], key: "chart" | "figures", limit: number) {
  const values = rows.map(row => row[key] ?? Infinity).sort((a, b) => a - b);
  const hits = values.filter(ms => ms <= limit).length;
  const percentile = (p: number) => {
    const ms = values[Math.ceil(p * values.length) - 1]!;
    return Number.isFinite(ms) ? Math.ceil(ms) + " ms" : "not shown";
  };
  console.log(key, hits, "of", rows.length, "within", limit, "ms. Median", percentile(.5), "p95", percentile(.95), "missing", values.filter(v => !Number.isFinite(v)).length);
  return hits >= rows.length * .95;
}

function reportLoad(when: string) {
  const load = process.platform === "win32" ? "unavailable" : loadavg()[0]!.toFixed(1);
  console.log(when, "one-minute load", load, "available CPUs", availableParallelism());
}

const limit = TIMES["Switch to a stock seen before: everything"]!;
const desk = await openDesk(stocks.slice(STOCKS.length), { files: true });
try {
  const page = await openBrowser(1440, 900);
  try {
    await page.open(desk.site + "#" + stocks[0]!.symbol);
    await page.tab.waitForSelector("#tablewrap tr[data-symbol]");
    await page.tab.waitForSelector("#years tbody td", { state: "attached" });
    await page.tab.waitForSelector("#chartside:not(.waiting) #legend span", { state: "attached" });
    // Measure an open list after startup and the deferred panel script. speed:visit covers startup.
    await wait(4000);
    reportLoad("Before switches");
    const rows = await page.tab.evaluate(walk, stocks.slice(1).map(s => s.symbol));
    reportLoad("After switches");
    assert.deepEqual(rows.map(row => row.actual), rows.map(row => row.symbol), "one step per key in list order");
    const chart = report(rows, "chart", limit);
    const figures = report(rows, "figures", limit);
    assert.deepEqual(page.errors, []);
    assert.ok(chart && figures, "At least 48 of 50 switches must meet each deadline");
  } finally {
    await page.close();
  }
} finally {
  desk.close();
}
