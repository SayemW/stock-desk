// A day whose volume Yahoo has lost, on the chart: `npm run test:page`. PICTURES names a folder for what it looks like.
import assert from "node:assert/strict";
import { after, before, test } from "node:test";
import type { History } from "../../src/shared/types.ts";
import { openBrowser, type Page } from "../../scripts/browser.ts";
import { openDesk, STOCKS } from "./desk.ts";

const { symbol } = STOCKS[0]!;
let desk: Awaited<ReturnType<typeof openDesk>>, page: Page, lost = "";
before(async () => {
  desk = await openDesk();
  page = await openBrowser(1440, 900);
  page.tab.setDefaultTimeout(20_000);
  await page.tab.route(`**/api/history/${symbol}`, async (route) => {
    const history = (await (await route.fetch()).json()) as History, last = history.bars.at(-1)!;
    lost = last.time;
    await route.fulfill({ json: { ...history, bars: [...history.bars.slice(0, -1), { ...last, volume: 0 }] } });
  });
  await page.open(`${desk.site}#${symbol}`);
});
after(async () => {
  await page?.close();
  desk?.close();
});

const picture = async (name: string) => { if (process.env.PICTURES) await page.tab.locator("#chartside").screenshot({ path: `${process.env.PICTURES}/${name}.png` }); };
/** The line over the chart, once the latest bar's volume is said not to be known. */
async function says(before = "") {
  await page.tab.waitForFunction((day) => {
    const text = document.querySelector("#chartside:not(.waiting) #legend")?.textContent ?? "";
    return text.includes("Vol not known") && (!day || text.startsWith(day));
  }, before);
}

test("the day has no volume, nor do its week and its month, and the days before keep theirs", async () => {
  await says();
  assert.match((await page.tab.locator("#legend").textContent())!, new RegExp(`^${lost} `));
  await picture("lost-days");
  const { x, y, width, height } = (await page.tab.locator("#chart").boundingBox())!;
  await page.tab.mouse.move(x + width * 0.4, y + height * 0.3);
  await page.tab.waitForFunction(() => /Vol 1\.\dM/.test(document.querySelector("#legend")!.textContent!));
  await page.tab.mouse.move(5, 5);
  for (const timeframe of ["W", "M"]) {
    await page.tab.locator(`#timeframes [data-t="${timeframe}"]`).click();
    await page.tab.waitForFunction((t) => document.querySelector(`#timeframes [data-t="${t}"]`)!.getAttribute("aria-pressed") === "true", timeframe);
    await says(lost);
    await picture(`lost-${timeframe}`);
  }
});
