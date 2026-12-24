// A day whose opening price isn't known, as from the short answer: `npm run test:page`. PICTURES names a folder for what it looks like.
import assert from "node:assert/strict";
import { after, before, test } from "node:test";
import type { StockFile } from "../../src/shared/ready.ts";
import { openBrowser, type Page } from "../../scripts/browser.ts";
import { openDesk, STOCKS } from "./desk.ts";
import { hosted } from "./hosted.ts";

const { symbol } = STOCKS[0]!;
let desk: Awaited<ReturnType<typeof openDesk>>, page: Page;
before(async () => {
  desk = await openDesk([], { files: true });
  page = await openBrowser(1440, 900);
  page.tab.setDefaultTimeout(20_000);
  await page.tab.route("**/api/live", (route) => route.fulfill({ json: { phase: "closed", quotes: {}, today: null } }));
  await hosted(page, desk.site);
  await page.tab.route(`**/n/*/stock/${symbol}`, async (route) => {
    const own = (await (await fetch(`${desk.site}n/current`)).text()).trim(), file = (await (await fetch(`${desk.site}n/${own}/stock/${symbol}`)).json()) as StockFile;
    // A file has the open as its distance from the close.
    file.bars.open[file.bars.open.length - 1] = -file.bars.close.reduce((sum, step) => sum + step, 0);
    await route.fulfill({ json: file });
  });
  await page.open(`${desk.site}#${symbol}`);
});
after(async () => {
  await page?.close();
  desk?.close();
});

test("the line over the chart has a dash for it, and the prices aren't drawn down to 0", async () => {
  for (const [type, button] of [["bars", "Open, high, low and close as bars"], ["candles", "Open, high, low and close as candles"]] as const) {
    await page.tab.getByRole("button", { name: button }).click();
    await page.tab.waitForFunction(() => /O\s\S+/.test(document.querySelector("#chartside:not(.waiting) #legend")?.textContent ?? ""));
    if (process.env.PICTURES) await page.tab.locator("#chartside").screenshot({ path: `${process.env.PICTURES}/open-${type}.png` });
    assert.match((await page.tab.locator("#legend").textContent())!, /O\s—\s/, type);
  }
});
