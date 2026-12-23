// The first download, with closes for all stocks and full days for some: `npm run test:page`. PICTURES names a folder for what it looks like.
import assert from "node:assert/strict";
import { after, before, test } from "node:test";
import { openBrowser, type Page } from "../../scripts/browser.ts";
import { firstWords } from "../../src/shared/first-words.ts";
import type { TableValues } from "../../src/shared/measure-types.ts";
import { openDesk, STOCKS } from "./desk.ts";

let desk: Awaited<ReturnType<typeof openDesk>>, page: Page;
const [whole, waiting] = STOCKS.map((s) => s.symbol) as [string, string];
const filling = { phase: "days" as const, closes: 5870, days: 1240, of: 5913, minutes: 33 };

before(async () => {
  desk = await openDesk();
  page = await openBrowser(1440, 900);
  page.tab.setDefaultTimeout(20_000);
  await page.tab.route("**/api/status", async (route) => {
    const status = await (await route.fetch()).json();
    await route.fulfill({ json: { ...status, running: true, first: firstWords(filling), filling } });
  });
  await page.tab.route("**/api/values", async (route) => {
    const found = (await (await route.fetch()).json()) as TableValues;
    const rows = found.rows.map((row) => (row.symbol === waiting ? { ...row, closesOnly: true, before: null, values: { ...row.values, volumeVsAverage: null, offHigh: null } } : row));
    await route.fulfill({ json: { ...found, rows } });
  });
  await page.open(`${desk.site}#${whole}`);
});
after(async () => {
  await page?.close();
  desk?.close();
});

test("the bar says what is ready, and a dash in the table that it's still loading", async () => {
  await page.tab.waitForFunction(() => /ready/.test(document.querySelector("#late")?.textContent ?? ""));
  const cells = (symbol: string) => page.tab.locator(`#tablewrap tr[data-symbol="${symbol}"] td[title="Still loading"]`);
  await cells(waiting).first().waitFor();
  assert.deepEqual([await cells(waiting).count(), await cells(whole).count()], [2, 0]);
  assert.equal(await page.tab.locator("#late").innerText(), "Prices of 5,870 stocks ready. Volume, highs and lows: 1,240 of 5,913, 33 min left");
  assert.ok(!(await page.tab.locator("#download").innerText()).includes("Downloading"));
  const cut = await page.tab.evaluate(() => { const bar = document.querySelector("#late")!; return bar.scrollWidth > bar.clientWidth + 1 && getComputedStyle(bar).display !== "inline"; });
  assert.equal(cut, false);
  if (process.env.PICTURES) await page.tab.screenshot({ path: `${process.env.PICTURES}/first-start.png` });
  assert.deepEqual(page.errors, []);
});

test("the window for the columns opens, and what is chosen there is in the table", async () => {
  await page.tab.evaluate(() => document.querySelector<HTMLButtonElement>("#columns")!.click());
  const editor = page.tab.locator("#column-editor");
  await editor.getByLabel("Find a column").fill("beta");
  await editor.getByRole("checkbox").first().check();
  await editor.getByRole("button", { name: "Save" }).click();
  await page.tab.locator("#tablewrap th", { hasText: "Beta" }).waitFor();
  assert.deepEqual(page.errors, []);
});
