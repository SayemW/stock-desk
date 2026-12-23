// The other speed goals, on a fresh local desk with a simulated connection.
import assert from "node:assert/strict";
import type { Page as Tab } from "playwright-core";
import { openBrowser } from "../../scripts/browser.ts";
import { openDesk, STOCKS } from "./desk.ts";

const first = STOCKS[0]!.symbol;
const unseen = "ZZTOP";
const failures: string[] = [];
function note(name: string, ms: number, aim: number) {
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
  const context = tab.context();
  const network = await context.newCDPSession(tab);
  await network.send("Network.enable");
  await network.send("Network.emulateNetworkConditions", { offline: true, latency: 0, downloadThroughput: 0, uploadThroughput: 0 });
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
    await network.detach();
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
  const sort = await timed(() => [...document.querySelectorAll("#tablewrap th")].find(th => th.textContent.startsWith("Price"))!.click(),
    () => /[↑↓]/.test(text("#tablewrap thead")));
  document.querySelector<HTMLButtonElement>("#tablewrap th .flagging")!.click();
  const filter = await timed(() => [...document.querySelectorAll<HTMLButtonElement>(".flags button")].find(b => b.textContent.startsWith("Any flag"))!.click(),
    () => text("#row-count").includes("with any flag"));
  return { screen, sort, filter };
}

const desk = await openDesk([], [{ symbol: unseen, name: "Unseen Company", exchange: "NYSE" }]);
try {
  const page = await openBrowser(1440, 900);
  try {
    const tab = page.tab, url = desk.site + "#" + first;
    await page.slow({ megabits: 25, delay: 40, processor: 1 });
    await page.open(url);
    note("First visit", await usable(tab, first), 1500);
    const from = await tab.evaluate(s => { const start = performance.now(); location.hash = s; return start; }, unseen);
    note("Unseen stock", await usable(tab, unseen, from), 200);
    await tab.evaluate(s => {
      localStorage.setItem("stock-flags", JSON.stringify({ [s]: 1 }));
      localStorage.setItem("stock-desk:screens", JSON.stringify([{ id: "speed-all", folder: "Speed", name: "All", rules: [{ measure: "price", min: 0 }] }]));
    }, first);
    await page.open(url.split("#")[0]! + "?table#" + first);
    await usable(tab, first);
    for (const [name, ms] of Object.entries(await tab.evaluate(tableActions))) note(name, ms, 50);
    note("Offline return", await offline(tab, url), 500);
    assert.deepEqual(page.errors, []);
    assert.deepEqual(failures, [], "Speed targets missed");
  } finally {
    await page.close();
  }
} finally {
  desk.close();
}
