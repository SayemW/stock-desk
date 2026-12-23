// What stays in the browser of someone who is no longer signed in: `npm run test:page`.
import assert from "node:assert/strict";
import { after, before, test } from "node:test";
import { openBrowser, type Page } from "../../scripts/browser.ts";
import { openDesk } from "./desk.ts";

let desk: Awaited<ReturnType<typeof openDesk>>, page: Page;
before(async () => {
  desk = await openDesk();
  page = await openBrowser(1200, 800);
  page.tab.setDefaultTimeout(20_000);
  // Nothing new comes in while it's looked at what goes.
  await page.tab.route("**/n/**", (route) => route.fulfill({ status: 404 }));
});
after(async () => {
  await page?.close();
  desk?.close();
});

/** A night's file and the page itself, as an earlier visit left them. */
const leave = () => page.tab.evaluate(async () => {
  localStorage.setItem("night", "one");
  await (await caches.open("nights")).put("/n/one/first", new Response("{}"));
  await (await caches.open("page")).put("/", new Response("the page"));
});
const emptied = () => page.tab.waitForFunction(async () => localStorage.getItem("night") === null && !(await caches.has("nights")) && !(await caches.has("page")));

test("the page before signing in clears away the night's files", async () => {
  await page.open(`${desk.site}/privacy.html`);
  await leave();
  await page.open(`${desk.site}/sign-in.html`);
  await emptied();
});

test("so does the app when the session has ended somewhere else", async () => {
  await page.open(`${desk.site}/privacy.html`);
  await leave();
  await page.tab.evaluate(() => { localStorage.setItem("own-person", "7"); });
  await page.tab.route("**/auth/me", (route) => route.fulfill({ json: { signIn: true, id: null, name: null } }));
  await page.open(desk.site);
  await page.tab.locator("#notice", { hasText: "no longer signed in" }).waitFor();
  assert.equal(await page.tab.evaluate(() => localStorage.getItem("own-person")), null);
  // Opened again it may make itself a store, with nothing in it.
  assert.equal(await page.tab.evaluate(async () => (await (await caches.open("nights")).keys()).length), 0);
  assert.equal(await page.tab.evaluate(() => caches.has("page")), false);
});
