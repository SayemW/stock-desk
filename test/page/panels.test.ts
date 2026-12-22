// Each side panel with a stock, an index and a group on the chart: `npm run test:page`.
import assert from "node:assert/strict";
import { after, before, test } from "node:test";
import { openBrowser, type Page } from "../../scripts/browser.ts";
import { groupSymbol } from "../../src/shared/industry.ts";
import { openDesk, STOCKS } from "./desk.ts";

let desk: Awaited<ReturnType<typeof openDesk>>, page: Page;
before(async () => {
  desk = await openDesk();
  page = await openBrowser(1440, 900);
  page.tab.setDefaultTimeout(20_000);
});
after(async () => {
  await page?.close();
  desk?.close();
});

const PANELS = ["alerts", "industry", "checklist", "numbers", "owners", "technical", "news", "notes", "market"];

/** What each panel says once it's done. */
async function textsOf(symbol: string): Promise<Record<string, string>> {
  await page.open(`${desk.site}#${symbol}`);
  await page.tab.waitForFunction(() => document.querySelector("#legend")?.textContent && !document.querySelector("#title")!.textContent!.includes("…"));
  const texts: Record<string, string> = {};
  for (const id of PANELS) {
    await page.tab.locator(`#strip [data-panel="${id}"]`).click();
    await page.tab.waitForFunction((title) => {
      const panel = document.querySelector<HTMLElement>("#panel")!, [header, ...rest] = panel.children;
      return header?.textContent!.toLowerCase().startsWith(title) && rest.length > 0 && !panel.querySelector(".leaving, .coming") && rest.some((r) => r.textContent) && !/…$/m.test(panel.innerText);
    }, id);
    texts[id] = await page.tab.locator("#panel").innerText();
  }
  return texts;
}

const RAW = /not found|No US stock|undefined|\bNaN\b|\[object|\berror\b/i;

test("every panel has something to say of a stock, an index and a group, and none shows a raw error", async () => {
  const group = groupSymbol("Computers and hardware");
  for (const symbol of [STOCKS[0]!.symbol, "^GSPC", group]) {
    const texts = await textsOf(symbol);
    for (const [id, text] of Object.entries(texts)) assert.doesNotMatch(text, RAW, `${symbol}, ${id}`);
    assert.match(texts.checklist!, symbol.startsWith("^") ? /Choose a stock/ : /\d of \d+ met/i, symbol);
    if (symbol === group) assert.match(texts.news!, /one of its stocks/);
  }
  assert.deepEqual(page.errors, []);
});

test("an alert on a group, from when one could be set, says that it isn't checked", async () => {
  const alert = { symbol: groupSymbol("Computers and hardware"), kind: "price", above: true, target: 500, since: 1 };
  await page.tab.evaluate((all) => localStorage.setItem("stock-desk:alerts", all), JSON.stringify([alert, { ...alert, symbol: STOCKS[0]!.symbol, target: 1e6 }]));
  await page.tab.reload();
  await page.tab.locator('#strip [data-panel="alerts"]').click();
  const rows = page.tab.locator("#panel .alerts li");
  await rows.nth(1).waitFor();
  assert.deepEqual((await rows.allInnerTexts()).map((text) => /Not checked/.test(text)), [true, false]);
});
