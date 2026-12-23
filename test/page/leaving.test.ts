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

/**
 * What the page did from here on, for when a wait fails: this test has failed at GitHub now and then, and never
 * here. Every text `#notice` had is kept across the page's own reloads, as another may have taken its place.
 */
async function witness() {
  const began = Date.now(), seen: string[] = [], note = (what: string) => { seen.push(`${Date.now() - began} ms: ${what}`); };
  const pathOf = (url: string) => new URL(url).pathname;
  page.tab.on("framenavigated", (frame) => note(`opened ${frame.url()}`));
  page.tab.on("response", (answer) => { if (!answer.ok() || pathOf(answer.url()).startsWith("/auth/")) note(`${answer.status()} for ${pathOf(answer.url())}`); });
  page.tab.on("requestfailed", (request) => note(`no answer for ${pathOf(request.url())}: ${request.failure()?.errorText}`));
  await page.tab.addInitScript(() => {
    const keep = (text: string) => sessionStorage.setItem("test-seen", `${sessionStorage.getItem("test-seen") ?? ""}[${text}]`);
    keep(`page begins, person ${localStorage.getItem("own-person")}`);
    new MutationObserver((changes) => {
      const box = document.querySelector("#notice");
      if (changes.some(({ target }) => target === box)) keep(`notice: ${box?.textContent}`);
    }).observe(document, { subtree: true, childList: true });
  });
  return async () => [
    ...seen, ...page.errors,
    `now: ${JSON.stringify(await page.tab.evaluate(() => ({ notice: document.querySelector("#notice")?.outerHTML, person: localStorage.getItem("own-person"), session: { ...sessionStorage } })))}`,
  ].join("\n");
}

test("so does the app when the session has ended somewhere else", async () => {
  await page.open(`${desk.site}/privacy.html`);
  await leave();
  await page.tab.evaluate(() => { localStorage.setItem("own-person", "7"); });
  const told = await witness();
  await page.tab.route("**/auth/me", (route) => route.fulfill({ json: { signIn: true, id: null, name: null } }));
  await page.open(desk.site);
  await page.tab.locator("#notice", { hasText: "no longer signed in" }).waitFor()
    .catch(async (error: unknown) => { throw new Error(`The page never said so.\n${await told()}`, { cause: error }); });
  assert.equal(await page.tab.evaluate(() => localStorage.getItem("own-person")), null);
  // Opened again it may make itself a store, with nothing in it.
  assert.equal(await page.tab.evaluate(async () => (await (await caches.open("nights")).keys()).length), 0);
  assert.equal(await page.tab.evaluate(() => caches.has("page")), false);
});

test("the app says so, too, when another answer tells it first", async () => {
  await page.tab.unroute("**/auth/me");
  await page.open(`${desk.site}/privacy.html`);
  await page.tab.evaluate(() => { sessionStorage.clear(); localStorage.setItem("own-person", "7"); });
  // Clearing away takes a while, and who is signed in is answered in the middle of it.
  await page.tab.addInitScript(() => {
    const clear = caches.delete.bind(caches);
    caches.delete = (name) => new Promise((done) => { setTimeout(() => done(clear(name)), 400); });
  });
  const refused = page.tab.waitForResponse((answer) => answer.status() === 412);
  await page.tab.route("**/auth/me", async (route) => {
    await refused;
    await new Promise((done) => { setTimeout(done, 100); });
    await route.fulfill({ json: { signIn: true, id: null, name: null } });
  });
  await page.open(desk.site);
  await page.tab.waitForFunction(() => sessionStorage.getItem("test-seen")?.includes("[page begins, person null]"));
  await page.tab.locator("#notice", { hasText: "no longer signed in" }).waitFor({ timeout: 5000 });
});

test("who signs out themselves isn't told that their session ended, also where one had before", async () => {
  await page.tab.unroute("**/auth/me");
  let id: number | null = 7;
  await page.tab.route("**/auth/me", (route) => route.fulfill({ json: { signIn: true, id, name: id && "Ann" } }));
  await page.tab.route("**/auth/out", (route) => { id = null; return route.fulfill({ json: {} }); });
  // The server here knows nobody, and would end the session at once.
  await page.tab.route("**/api/**", (route) => route.fulfill({ status: 503, json: {} }));
  await page.open(`${desk.site}/privacy.html`);
  await page.tab.evaluate(() => { sessionStorage.setItem("own-ended", "yes"); localStorage.setItem("own-person", "7"); });
  await page.open(desk.site);
  await page.tab.waitForFunction(() => document.querySelector("#account")?.textContent?.includes("Sign out"));
  await page.tab.evaluate(() => { sessionStorage.removeItem("test-seen"); [...document.querySelectorAll<HTMLElement>("#account button")].find((b) => b.textContent === "Sign out")!.click(); });
  await page.tab.waitForFunction(() => document.querySelector("#account")?.textContent === "Sign in");
  await page.tab.waitForTimeout(500);
  const seen = await page.tab.evaluate(() => sessionStorage.getItem("test-seen") ?? "");
  assert.match(seen, /page begins, person null/);
  assert.doesNotMatch(seen, /no longer signed in/);
});
