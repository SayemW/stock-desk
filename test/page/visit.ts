// The other speed goals, on a fresh local desk with a simulated connection.
import { TIMES } from "../../scripts/goals.ts";
import assert from "node:assert/strict";
import type { Page as Tab } from "playwright-core";
import { openBrowser } from "../../scripts/browser.ts";
import { hosted } from "./hosted.ts";
import { openDesk, STOCKS } from "./desk.ts";

const first = STOCKS[0]!.symbol;
const unseen = "ZZTOP";
const failures: string[] = [];
function note(name: string, ms: number) {
  const aim = TIMES[name]!;
  assert.ok(Number.isFinite(aim), name);
  console.log(name, Number.isFinite(ms) ? Math.ceil(ms) + " ms" : "unavailable", "target", aim, "ms");
  if (ms > aim) failures.push(name);
}

async function usable(tab: Tab, symbol: string, from = 0) {
  await tab.waitForFunction(s => {
    const text = (selector: string) => document.querySelector(selector)?.textContent ?? "";
    return location.hash === "#" + s && text("#title").startsWith(s + " ") &&
      text("#chartside:not(.waiting) #legend") && /RS Rating\s*\d/.test(text("#ratings")) &&
      document.querySelector("#years tbody td") && document.querySelector("#tablewrap tr[data-symbol]");
  }, symbol, { timeout: 10000 });
  return tab.evaluate(start => new Promise<number>(done =>
    requestAnimationFrame(() => setTimeout(() => done(performance.now() - start)))), from);
}

async function offline(tab: Tab, url: string) {
  desk.close();
  await tab.context().setOffline(true);
  const reachable = await tab.evaluate(() => fetch("/api/status", { cache: "no-store" }).then(() => true, () => false));
  assert.equal(reachable, false, "Network still reachable before offline visit");
  await tab.goto("about:blank");
  try {
    await tab.goto(url, { waitUntil: "commit", timeout: 3000 });
    return await usable(tab, first);
  } catch (error) {
    console.log("Offline:", String(error).split("\n")[0]);
    return Infinity;
  } finally {
    await tab.context().setOffline(false);
  }
}

// Run in the page, including the frame that shows the result.
async function tableActions() {
  const text = (selector: string) => document.querySelector(selector)?.textContent ?? "";
  const timed = async (act: () => void, ready: () => boolean) => {
    const start = performance.now();
    act();
    while (!ready()) {
      if (performance.now() - start > 5000) throw new Error("Table did not update: " + text("#report-title"));
      await new Promise(requestAnimationFrame);
    }
    await new Promise(resolve => requestAnimationFrame(() => setTimeout(resolve)));
    return performance.now() - start;
  };
  const picker = document.querySelector<HTMLSelectElement>("#reports")!;
  const screen = await timed(() => {
    picker.value = "speed-all";
    picker.dispatchEvent(new Event("change"));
  }, () => !!document.querySelector("#report-title")?.getAttribute("title")?.includes(" found ") && !!document.querySelector("tr[data-symbol]"));
  const sort = await timed(() => [...document.querySelectorAll<HTMLTableCellElement>("#tablewrap th")].find(th => th.textContent.startsWith("Price"))!.click(),
    () => /[↑↓]/.test(text("#tablewrap thead")));
  document.querySelector<HTMLButtonElement>("#tablewrap th .flagging")!.click();
  const filter = await timed(() => [...document.querySelectorAll<HTMLButtonElement>(".flags button")].find(b => b.textContent.startsWith("Any flag"))!.click(),
    () => text("#row-count").includes("with any flag"));
  return { "Open every stock in the table": screen, "Sort every stock": sort, "Filter by flag": filter };
}

// A source that trades continuously and always gives the latest print on request.
// Measure the age of the quote actually in the header, including time between requests.
async function age(symbol: string) {
  const time = document.querySelector("#legend")!.textContent.slice(0, 10);
  const fetch = window.fetch, stamps = new Map<string, number>();
  window.fetch = async (input, init) => {
    if (!String(input).endsWith("/api/live")) return fetch(input, init);
    const price = 123 + stamps.size / 100, at = Date.now();
    stamps.set(price.toFixed(2), at);
    const bar = { time, open: price, close: price, high: price, low: price, volume: 1e6, partial: true };
    return Response.json({ phase: "open", quotes: { [symbol]: { price, at, change: null } }, today: { symbol, bar, previousClose: null } });
  };
  try {
    document.dispatchEvent(new Event("visibilitychange"));
    const start = Date.now();
    let oldest = 0;
    while (Date.now() - start < 12_000) {
      await new Promise(resolve => setTimeout(resolve, 100));
      const at = stamps.get(document.querySelector("#last b")?.textContent ?? "");
      if (!at && Date.now() - start > 2000) return Infinity;
      if (at) oldest = Math.max(oldest, Date.now() - at);
    }
    return oldest;
  } finally {
    window.fetch = fetch;
  }
}

const desk = await openDesk([], { files: true, unlisted: [{ symbol: unseen, name: "Unseen Company", exchange: "NYSE" }] });
try {
  const page = await openBrowser(1440, 900);
  try {
    const tab = page.tab, url = desk.site + "#" + first;
    await page.slow({ megabits: 25, delay: 40, processor: 1 });
    await page.open(url);
    note("First page: name, ratings and years too", await usable(tab, first));
    const from = await tab.evaluate(s => { const start = performance.now(); location.hash = s; return start; }, unseen);
    note("Switch to a stock not seen yet: everything", await usable(tab, unseen, from));
    await page.slow({ megabits: 1000, delay: 0, processor: 1 });
    await tab.evaluate(s => {
      localStorage.setItem("stock-flags", JSON.stringify({ [s]: 1 }));
      localStorage.setItem("stock-desk:screens", JSON.stringify([{ id: "speed-all", folder: "Speed", name: "All", rules: [{ measure: "price", min: 0 }] }]));
    }, first);
    await page.open(url.split("#")[0]! + "?table#" + first);
    await usable(tab, first);
    for (const [name, ms] of Object.entries(await tab.evaluate(tableActions))) note(name, ms);
    note("Simulated quote age", await tab.evaluate(age, first));
    const returning = await openBrowser(1440, 900);
    try {
      await hosted(returning, desk.site);
      await returning.open(url);
      await usable(returning.tab, first);
      await returning.tab.waitForFunction(async () => !!(await (await caches.open("page")).match("/kept-page")));
      await returning.tab.unrouteAll();
      note("Offline return", await offline(returning.tab, url));
      assert.deepEqual(returning.errors, []);
    } finally {
      await returning.close();
    }
    assert.deepEqual(page.errors, []);
    assert.deepEqual(failures, [], "Speed targets missed");
  } finally {
    await page.close();
  }
} finally {
  desk.close();
}
