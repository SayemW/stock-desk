// What an open page does when a newer build of it, or a night of another form, is there: `npm run test:page`.
import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { after, before, beforeEach, test } from "node:test";
import { openBrowser, type Page } from "../../scripts/browser.ts";
import { openDesk, STOCKS } from "./desk.ts";

let desk: Awaited<ReturnType<typeof openDesk>>, page: Page;
/** What the server says of the build and the night; null for what it says itself. */
let build: string | null, night: string | null;
before(async () => {
  desk = await openDesk();
  page = await openBrowser(1200, 800);
  page.tab.setDefaultTimeout(20_000);
  await page.tab.route("**/build.json", (route) => (build === null ? route.continue() : route.fulfill({ json: { build } })));
  await page.tab.route("**/n/current", (route) => (night === null ? route.continue() : route.fulfill({ body: night })));
});
after(async () => {
  await page?.close();
  desk?.close();
});
beforeEach(() => {
  build = null;
  night = null;
});

const partsThere = () => readdirSync("dist").filter((f) => /^part-\w+\.js$/.test(f));
const partsHere = () => page.tab.evaluate(() => performance.getEntriesByType("resource").flatMap((r) => /part-\w+\.js$/.exec(r.name)?.[0] ?? []));
/** The one with the library of indicators, the only one that isn't fetched beforehand. */
const missing = async () => { const here = await partsHere(); return partsThere().filter((part) => !here.includes(part)); };
const symbol = STOCKS[2]!.symbol;
async function open() {
  await page.open("about:blank");
  await page.open(`${desk.site}#${symbol}`);
  await page.tab.waitForFunction(() => document.querySelector("#legend")?.textContent);
  await page.tab.evaluate(() => { document.body.dataset.before = "yes"; });
}
const isStill = () => page.tab.evaluate(() => document.body.dataset.before === "yes");
const begunAnew = () => page.tab.waitForFunction((hash) => document.body && !document.body.dataset.before && location.hash === hash && document.querySelector("#legend")?.textContent, `#${symbol}`);
const newNight = () => page.tab.evaluate(() => { document.dispatchEvent(new Event("new-night")); });
/** As if the person went to another tab. */
const hide = (hidden: boolean) => page.tab.evaluate((is) => {
  Object.defineProperty(document, "hidden", { value: is, configurable: true });
  document.dispatchEvent(new Event("visibilitychange"));
}, hidden);
const moment = () => page.tab.waitForTimeout(500);

test("a newer build is taken with a new night, once nobody looks, and only once", async () => {
  await open();
  build = "another";
  await hide(true);
  await moment();
  assert.ok(await isStill(), "without a new night it can wait");
  await hide(false);
  await newNight();
  await moment();
  assert.ok(await isStill(), "someone is looking");
  await hide(true);
  await begunAnew();
  // The page it got is still this one, as far as it can tell: it doesn't go round in circles.
  await page.tab.evaluate(() => { document.body.dataset.before = "yes"; });
  await newNight();
  await hide(true);
  await moment();
  assert.ok(await isStill());
});

test("the same build isn't begun anew, however many nights come", async () => {
  await open();
  await newNight();
  await hide(true);
  await moment();
  assert.ok(await isStill());
});

test("where the newest night has another form and the newer build is there, the page begins anew at once", async () => {
  await page.tab.evaluate(() => sessionStorage.clear());
  night = "2099-01-01-f99-2230";
  build = "third";
  await page.open("about:blank");
  await page.open(`${desk.site}#${symbol}`);
  await page.tab.waitForFunction(() => sessionStorage.getItem("begun-for")?.startsWith("third"));
  // It gets this same build again, and then still works without the night.
  await page.tab.waitForFunction(() => document.querySelector("#legend")?.textContent);
});

test("what a click opens is fetched beforehand, so an upload can't take it away", async () => {
  await page.tab.evaluate(() => sessionStorage.clear());
  await open();
  // All parts but one are there: the ones the page starts with, and those it fetched since.
  for (const end = Date.now() + 15_000; (await missing()).length > 1 && Date.now() < end;) await page.tab.waitForTimeout(100);
  await moment();
  assert.equal((await missing()).length, 1);
  await page.tab.route("**/part-*.js", (route) => route.fulfill({ status: 404 }));
  await page.tab.locator('#strip [data-panel="numbers"]').click();
  await page.tab.locator("#panel", { hasText: "Numbers" }).waitFor();
  assert.ok(await isStill());
});

test("and where it's gone all the same, the page begins anew", async () => {
  await page.tab.unroute("**/part-*.js");
  await page.tab.evaluate(() => sessionStorage.clear());
  build = "fourth";
  // Only what's fetched later: without the others the page wouldn't start.
  const later = new Set(readdirSync("dist").filter((f) => f.endsWith(".js")).flatMap((f) => [...readFileSync(`dist/${f}`, "utf8").matchAll(/import\("\.\/(part-\w+\.js)"\)/g)].map((m) => m[1]!)));
  assert.ok(later.size);
  await page.tab.route((url) => later.has(url.pathname.slice(1)), (route) => route.fulfill({ status: 404 }));
  await page.open("about:blank");
  await page.open(`${desk.site}#${symbol}`);
  await page.tab.waitForFunction(() => sessionStorage.getItem("begun-for")?.startsWith("fourth"));
});

test("the library of indicators is fetched for who has one of its lines, and where it's gone the page begins anew", async () => {
  await page.tab.unrouteAll();
  await page.tab.route("**/build.json", (route) => (build === null ? route.continue() : route.fulfill({ json: { build } })));
  await page.tab.evaluate(() => sessionStorage.clear());
  await open();
  for (const end = Date.now() + 15_000; (await missing()).length > 1 && Date.now() < end;) await page.tab.waitForTimeout(100);
  const [library] = await missing();
  assert.ok(library);
  build = "fifth";
  await page.tab.route(`**/${library}`, (route) => route.fulfill({ status: 404 }));
  await page.tab.locator("#indicators > button").first().click();
  await page.tab.getByRole("searchbox", { name: "Search indicators" }).fill("obv");
  await page.tab.getByRole("button", { name: /^On-balance volume/ }).click();
  await page.tab.waitForFunction(() => sessionStorage.getItem("begun-for")?.startsWith("fifth"));
  await begunAnew();
  // The line was kept, and is drawn once the file is there.
  await page.tab.unroute(`**/${library}`);
  await page.tab.reload();
  await page.tab.waitForFunction(() => document.querySelector("#legend")?.textContent?.includes("OBV"));
});
