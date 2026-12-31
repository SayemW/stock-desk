// Going fast down a long list while the market is open, with the host's allowance for one person: `npm run test:page`.
import assert from "node:assert/strict";
import { after, before, test } from "node:test";
import { openBrowser, type Page } from "../../scripts/browser.ts";
import { closedAt, isSession } from "../../src/shared/calendar.ts";
import { MOST_LIVE, type LiveQuote } from "../../src/shared/live.ts";
import { SPARK_MOST } from "../../src/shared/spark.ts";
import { openDesk, STOCKS } from "./desk.ts";

const STEPS = 60, PACE = 280, A_MINUTE = 120;
/** The session after the last day that the made-up prices have, an hour before its close. */
const NOW = (() => {
  for (let at = Date.now(); ; at += 86_400_000) { const day = new Date(at).toISOString().slice(0, 10); if (isSession(day)) return closedAt(day) - 60 * 60_000; }
})();
const DAY = new Date(NOW).toISOString().slice(0, 10);
const stocks = [...STOCKS, ...Array.from({ length: 80 }, (_, i) => ({ symbol: `T${String.fromCharCode(65 + Math.floor(i / 26), 65 + (i % 26))}`, name: `Test ${i}`, exchange: "NYSE" }))];
/** No stock's own, so that it can only be from an answer. */
const price = (symbol: string) => 700 + stocks.findIndex((s) => s.symbol === symbol) + 0.25;
/** What was asked and when, and how often that was too much. */
/** Calls for anything else, which the host counts by themselves. */
let files = 0;
const calls: { at: number; open: string | null; symbols: string[] }[] = [];
let refused = 0, failing = false;

let desk: Awaited<ReturnType<typeof openDesk>>, page: Page;
before(async () => {
  desk = await openDesk(stocks.slice(STOCKS.length), { files: true });
  page = await openBrowser(1440, 900);
  page.tab.setDefaultTimeout(20_000);
  await page.tab.clock.install({ time: NOW });
  await page.tab.route("**/api/live", async (route) => {
    const { open, symbols } = route.request().postDataJSON() as { open: string | null; symbols: string[] }, at = Date.now();
    calls.push({ at, open, symbols });
    assert.ok(symbols.length <= MOST_LIVE);
    // The host's count is of the last minute, about.
    if (failing || calls.filter((c) => c.at > at - 60_000).length > A_MINUTE) {
      refused++;
      return route.fulfill({ status: 429, headers: { "retry-after": "60" }, json: { error: "Too many requests. Please wait a minute." } });
    }
    await new Promise((r) => setTimeout(r, 200));
    const quotes = Object.fromEntries([...symbols, ...(open ? [open] : [])].map((s): [string, LiveQuote] => [s, { price: price(s), change: 1, at: NOW, soFar: { high: price(s) + 1, low: price(s) - 1, volume: 5000 } }]));
    const bar = open && { time: DAY, open: price(open), high: price(open) + 1, low: price(open) - 1, close: price(open), volume: 5000, partial: true };
    return route.fulfill({ json: { phase: "open", quotes, today: open && { symbol: open, bar, previousClose: price(open) / 1.01, at: NOW } } });
  });
  page.tab.on("request", (request) => { if (/\/(api|n)\/(?!live)/.test(request.url())) files++; });
  await page.tab.routeWebSocket(/yahoo/, () => {});
  await page.open(`${desk.site}#${STOCKS[0]!.symbol}`);
  await page.tab.waitForFunction(() => /Composite\s*\d/.test(document.querySelector("#ratings")?.textContent ?? ""));
  await page.tab.waitForFunction((text) => document.querySelector("#last")?.textContent?.includes(text), price(STOCKS[0]!.symbol).toFixed(2));
  await page.tab.waitForFunction(([symbol, text]) => document.querySelector(`#tablewrap tr[data-symbol="${symbol}"]`)?.textContent?.includes(text!), [STOCKS[1]!.symbol, price(STOCKS[1]!.symbol).toFixed(2)]);
});
after(async () => {
  await page?.close();
  desk?.close();
});

/** In the browser: so many steps, and of each stock whether its price of today was there before the next. */
async function walk([steps, pace]: [number, number]) {
  const seen: { symbol: string; price: string; today: boolean }[] = [], start = performance.now();
  for (let i = 0; i < steps; i++) {
    document.body.dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowDown", bubbles: true, cancelable: true }));
    await new Promise((r) => setTimeout(r, start + (i + 1) * pace - performance.now()));
    const last = document.querySelector("#last > div:last-child");
    seen.push({ symbol: location.hash.slice(1), price: last?.querySelector("b")?.textContent ?? "", today: !!last?.textContent?.includes("Today so far") });
  }
  return seen;
}

test("sixty steps at 0.28 s: no call too many, today's price on each, and the last one's bar within two seconds", async () => {
  const from = calls.length, had = files, seen = await page.tab.evaluate(walk, [STEPS, PACE] as [number, number]), stopped = Date.now();
  const last = seen.at(-1)!.symbol;
  const during = calls.slice(from), asked = during.reduce((sum, c) => sum + (c.open ? 1 : 0) + Math.ceil(c.symbols.length / SPARK_MOST), 0);
  const without = seen.filter((s) => !s.today || s.price !== price(s.symbol).toFixed(2));
  console.log(`${during.length} calls for prices and ${files - had} for anything else, at most ${asked} requests to Yahoo, ${refused} refused, ${without.length} of ${STEPS} without today's price`);
  // With its opening price, which only the stock's own answer has.
  await page.tab.waitForFunction((day) => { const text = document.querySelector("#legend")?.textContent ?? ""; return text.startsWith(day) && !text.includes("O\u00a0—"); }, DAY);
  console.log(`the last one's bar ${Date.now() - stopped} ms after its time was over`);
  assert.equal(new Set(seen.map((s) => s.symbol)).size, STEPS);
  assert.equal(refused, 0);
  assert.ok(files - had < A_MINUTE / 2, `${files - had} other calls`);
  assert.deepEqual(without, []);
  assert.ok(Date.now() - stopped < 2000);
  assert.equal(calls.findLast((c) => c.open)!.open, last);
  assert.ok(during.length <= STEPS / 4, `${during.length} calls`);
  assert.deepEqual(page.errors, []);
});

test("after refused calls another stock is asked for as if there had been none, and again soon after one", async () => {
  failing = true;
  const from = refused;
  await page.tab.locator(`#tablewrap tr[data-symbol="${stocks[55]!.symbol}"]`).click();
  // The first two tries after the one that failed: 1.5 and 3 s later.
  for (const end = Date.now() + 8000; refused < from + 3 && Date.now() < end;) await new Promise((r) => setTimeout(r, 50));
  assert.ok(refused >= from + 3);
  failing = false;
  const clicked = Date.now(), next = stocks[57]!.symbol;
  await page.tab.locator(`#tablewrap tr[data-symbol="${next}"]`).click();
  await page.tab.waitForFunction(([name, day]) => { const text = document.querySelector("#legend")?.textContent ?? ""; return document.querySelector("#title")?.textContent?.startsWith(name!) && text.startsWith(day!) && !text.includes("O\u00a0—"); }, [next, DAY]);
  console.log(`${Date.now() - clicked} ms`);
  assert.ok(Date.now() - clicked < 2500);
});

test("back from a past day the rows have their prices of today again at once", async () => {
  // The stock beside, as the open one is asked for by itself.
  const { symbol } = stocks[56]!, cell = page.tab.locator(`#tablewrap tr[data-symbol="${symbol}"]`), now = price(symbol).toFixed(2);
  await page.tab.waitForFunction(([name, text]) => document.querySelector(`#tablewrap tr[data-symbol="${name}"]`)?.textContent?.includes(text!), [symbol, now]);
  const days = (await (await fetch(`${desk.site}api/history/${symbol}`)).json() as { bars: { time: string }[] }).bars;
  const today = await page.tab.evaluate(() => location.hash);
  await page.tab.evaluate((hash) => { location.hash = hash; }, `${today}@${days.at(-10)!.time}`);
  await page.tab.waitForFunction(() => !document.querySelector<HTMLElement>("#past")!.hidden);
  for (const end = Date.now() + 10_000; (await cell.textContent())?.includes(now) && Date.now() < end;) await new Promise((r) => setTimeout(r, 50));
  assert.ok(!(await cell.textContent())?.includes(now));
  await new Promise((r) => setTimeout(r, 4000));
  const back = Date.now();
  await page.tab.evaluate((hash) => { location.hash = hash; }, today);
  await page.tab.waitForFunction(([name, text]) => document.querySelector(`#tablewrap tr[data-symbol="${name}"]`)?.textContent?.includes(text!), [symbol, now]);
  console.log(`back after ${Date.now() - back} ms`);
  assert.ok(Date.now() - back < 3000);
});
