// The page in a real browser, on made-up stocks: `npm run test:page`.
import assert from "node:assert/strict";
import { after, before, test } from "node:test";
import { openBrowser, type Page } from "../../scripts/browser.ts";
import { FROM_LOSS, openDesk, STOCKS } from "./desk.ts";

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

/** Until a stock's name, prices, years and ratings are all there. */
const shown = (symbol: string) => page.tab.waitForFunction((s) => {
  const text = (of: string) => document.querySelector(of)?.textContent ?? "";
  return text("#title").startsWith(`${s} `) && !text("#title").includes("…") && text("#legend") !== "" && /20\d\d/.test(text("#years")) && /Composite\s*\d/.test(text("#ratings"));
}, symbol);

/** Where the parts of the page are, which mustn't depend on the stock. */
const places = () => page.tab.evaluate(() => Object.fromEntries(["body > header", "#masthead", "#chart", "#ratings", "#tablewrap"].map((of) => {
  const { x, y, width, height } = document.querySelector(of)!.getBoundingClientRect();
  return [of, [x, y, width, height].map(Math.round).join(" ")];
})));

test("from one stock to the next everything stays where it is", async () => {
  await page.open(`${desk.site}#${STOCKS[0]!.symbol}`);
  await shown(STOCKS[0]!.symbol);
  const first = await places();
  for (const { symbol } of STOCKS.slice(1, 6)) {
    await page.tab.locator(`#tablewrap tr[data-symbol="${symbol}"]`).click();
    await shown(symbol);
    assert.deepEqual(await places(), first, symbol);
  }
  assert.deepEqual(page.errors, []);
});

test("a change in earnings from a loss is marked, beside the chart and in the table", async () => {
  await page.open(`${desk.site}#${FROM_LOSS}`);
  await shown(FROM_LOSS);
  assert.match(await page.tab.locator("#years").innerText(), /L \+\d/);
  const row = page.tab.locator(`#tablewrap tr[data-symbol="${FROM_LOSS}"]`), cell = row.locator("td", { hasText: /^L \+/ });
  await cell.waitFor();
  assert.match((await cell.getAttribute("title"))!, /From a loss/);
  assert.deepEqual(page.errors, []);
});

test("a column's title sorts the table by it, and once more the other way round", async () => {
  const prices = () => page.tab.locator("#tablewrap tbody tr").evaluateAll((rows) => {
    const at = [...document.querySelectorAll("#tablewrap th")].findIndex((th) => th.textContent!.startsWith("Price"));
    return rows.map((row) => Number((row as HTMLTableRowElement).cells[at]!.textContent!.replaceAll(",", "")));
  });
  const title = page.tab.locator("#tablewrap th", { hasText: /^Price/ });
  await title.click();
  const once = await prices(), sorted = [...once].sort((a, b) => a - b), falls = once[0]! > once.at(-1)!;
  assert.ok(once.length >= 6 && once.every(Number.isFinite), String(once));
  assert.deepEqual(once, falls ? sorted.reverse() : sorted);
  await title.click();
  assert.deepEqual(await prices(), [...once].reverse());
  assert.deepEqual(page.errors, []);
});

test("going through a list, all of the next stock is asked for before it's opened, its ratings too", async () => {
  await page.open(`${desk.site}#${STOCKS[0]!.symbol}`);
  // Without what the tests before have opened.
  await page.tab.reload();
  await shown(STOCKS[0]!.symbol);
  const order = await page.tab.locator("#tablewrap tbody tr").evaluateAll((rows) => rows.map((row) => (row as HTMLElement).dataset.symbol!));
  const at = order.indexOf(STOCKS[0]!.symbol), next = order[(at + 1) % order.length]!, after = order[(at + 2) % order.length]!;
  const ahead = page.tab.waitForResponse((answer) => answer.url().endsWith(`/api/values/${after}`), { timeout: 5000 });
  await page.tab.keyboard.press("ArrowDown");
  await ahead;
  assert.equal(new URL(page.tab.url()).hash, `#${next}`);
  const again: string[] = [];
  page.tab.on("request", (request) => again.push(request.url()));
  await page.tab.keyboard.press("ArrowDown");
  await shown(after);
  assert.deepEqual(again.filter((url) => url.endsWith(`/api/values/${after}`)), []);
  assert.deepEqual(page.errors, []);
});
