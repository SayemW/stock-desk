// An evening's first round, whose night says so in its name: `npm run test:page`.
import assert from "node:assert/strict";
import { after, before, test } from "node:test";
import { openBrowser, type Page } from "../../scripts/browser.ts";
import { closedAt } from "../../src/shared/calendar.ts";
import { openDesk, STOCKS } from "./desk.ts";
import { hosted } from "./hosted.ts";

let desk: Awaited<ReturnType<typeof openDesk>>, page: Page;
before(async () => {
  desk = await openDesk([], { files: true });
  const { bars } = (await (await fetch(`${desk.site}api/history/${STOCKS[0]!.symbol}`)).json()) as { bars: { time: string }[] }, day = bars.at(-1)!.time;
  page = await openBrowser(1440, 900);
  page.tab.setDefaultTimeout(20_000);
  await page.tab.clock.install({ time: closedAt(day) + 20 * 60_000 });
  await page.tab.route("**/api/live", (route) => route.fulfill({ json: { phase: "after", quotes: {}, today: null } }));
  await hosted(page, desk.site, `${day}-f1-2117-first`);
  await page.open(`${desk.site}#${STOCKS[0]!.symbol}`);
});
after(async () => {
  await page?.close();
  desk?.close();
});

test("the line says what the first ratings are without, and not that all is up to date", async () => {
  await page.tab.clock.runFor(5000);
  await page.tab.waitForFunction(() => /ratings/i.test(document.querySelector("#late")?.textContent ?? ""));
  assert.match(await page.tab.locator("#late").innerText(), /^First ratings, without the day's volumes/);
  await page.tab.locator("#late").click();
  assert.match(await page.tab.locator("#data-card").innerText(), /without its volumes/);
  if (process.env.PICTURES) await page.tab.screenshot({ path: `${process.env.PICTURES}/first.png` });
  assert.deepEqual(page.errors, []);
});
