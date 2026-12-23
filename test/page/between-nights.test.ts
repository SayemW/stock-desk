// A page opened just as the night changes: its old files are gone, and the new night comes a moment later.
import assert from "node:assert/strict";
import { after, before, test } from "node:test";
import { openBrowser, type Page } from "../../scripts/browser.ts";
import { openDesk, STOCKS } from "./desk.ts";

const OLD = "home-before", { symbol } = STOCKS[2]!;
let desk: Awaited<ReturnType<typeof openDesk>>, page: Page, there = false;
before(async () => {
  desk = await openDesk();
  page = await openBrowser(1200, 800);
  page.tab.setDefaultTimeout(20_000);
  await page.tab.route("**/n/current", (route) => (there ? route.continue() : route.fulfill({ body: OLD })));
  await page.tab.route(`**/n/${OLD}/**`, (route) => route.fulfill({ status: 404, json: { error: "Not found" } }));
});
after(async () => {
  await page?.close();
  desk?.close();
});

test("what couldn't be opened is there with the new night, without a reload", async () => {
  await page.open(`${desk.site}#${symbol}`);
  await page.tab.waitForFunction(() => document.querySelector("#status")?.textContent);
  assert.ok(await page.tab.evaluate(() => document.querySelector("#chartside")!.classList.contains("waiting")));
  there = true;
  await page.tab.evaluate(() => { document.dispatchEvent(new Event("new-night")); });
  await page.tab.waitForFunction(() => !document.querySelector("#chartside")!.classList.contains("waiting") && document.querySelector("#legend")?.textContent);
  await page.tab.waitForFunction(() => /\d/.test(document.querySelector("#ratings")?.textContent ?? ""));
  assert.equal(await page.tab.evaluate(() => document.querySelector("#status")!.textContent), "");
});
