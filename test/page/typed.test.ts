// A stock that's searched for is fetched while its symbol is still being typed: `npm run test:page`.
import assert from "node:assert/strict";
import { after, before, test } from "node:test";
import { openBrowser, type Page } from "../../scripts/browser.ts";
import { openDesk, STOCKS } from "./desk.ts";
import { hosted } from "./hosted.ts";

const unseen = ["QXA", "QXAB", "QXAC", "QXAD", "QXAE"].map((symbol) => ({ symbol, name: `${symbol} Company`, exchange: "NYSE" }));
let desk: Awaited<ReturnType<typeof openDesk>>, page: Page;
before(async () => {
  desk = await openDesk([], { files: true, unlisted: unseen });
  page = await openBrowser(1440, 900);
  page.tab.setDefaultTimeout(20_000);
  await hosted(page, desk.site);
  await page.open(`${desk.site}#${STOCKS[0]!.symbol}`);
  await page.tab.waitForSelector("#years tbody td", { state: "attached" });
});
after(async () => {
  await page?.close();
  desk?.close();
});

test("the first matches are fetched from the second letter on, and Enter meanwhile asks for nothing twice", async () => {
  const { tab } = page, asked: string[] = [], ways: (() => void)[] = [];
  tab.on("request", (request) => {
    const path = decodeURIComponent(new URL(request.url()).pathname);
    if (/\/stocks?\/.*QX/.test(path)) asked.push(path.split("/").slice(3).join("/"));
  });
  await tab.route("**/stocks/*QX*", async (route) => {
    await new Promise<void>((go) => ways.push(go));
    await route.fallback();
  });
  const matches = tab.locator("#search li");
  await tab.keyboard.type("q");
  await matches.first().waitFor();
  assert.deepEqual(asked, []);
  await tab.keyboard.type("x");
  while (!ways.length) await tab.waitForTimeout(20);
  assert.deepEqual(asked, ["stocks/QXA,QXAB,QXAC"]);
  await tab.keyboard.type("ab");
  await tab.waitForFunction(() => document.querySelectorAll("#search li").length === 1);
  await tab.keyboard.press("Enter");
  await tab.waitForFunction(() => location.hash === "#QXAB");
  await tab.waitForTimeout(200);
  for (const go of ways) go();
  await tab.waitForFunction(() => document.querySelector("#title")?.textContent?.startsWith("QXAB ") && document.querySelector("#chartside:not(.waiting) #legend")?.textContent);
  assert.deepEqual(asked, ["stocks/QXA,QXAB,QXAC"]);
  assert.deepEqual(page.errors, []);
});
