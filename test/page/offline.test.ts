// The page without the network: `npm run test:page`.
import assert from "node:assert/strict";
import { after, before, test } from "node:test";
import { openBrowser, type Page } from "../../scripts/browser.ts";
import { openDesk, STOCKS } from "./desk.ts";

const [first, second] = STOCKS.map((s) => s.symbol) as [string, string], NIGHT = "2026-12-22-2230";
let desk: Awaited<ReturnType<typeof openDesk>>, page: Page;
before(async () => {
  desk = await openDesk([], { files: true });
  page = await openBrowser(1440, 900);
  page.tab.setDefaultTimeout(20_000);
  await page.tab.route("**/auth/me", (route) => route.fulfill({ json: { signIn: true, id: 7, name: "Ann" } }));
  await page.tab.route("**/api/own**", (route) => route.fulfill({ status: 503, json: { error: "Not here" } }));
  // The files of this computer, given out under a name as they have it at the host.
  await page.tab.route("**/n/**", async (route) => {
    const { pathname } = new URL(route.request().url()), own = (await (await fetch(`${desk.site}n/current`)).text()).trim();
    if (pathname === "/n/current") return route.fulfill({ body: NIGHT });
    return route.fulfill({ response: await route.fetch({ url: desk.site.slice(0, -1) + pathname.replace(NIGHT, own) }) });
  });
  // The desk's own server knows nobody, and has one set of lists.
  await page.tab.route("**/api/watch**", (route) => {
    const headers = route.request().headers();
    delete headers["x-person"];
    return route.continue({ headers });
  });
  await page.tab.addInitScript(() => { if (location.pathname === "/") localStorage.setItem("own-person", "7"); });
});
after(async () => {
  await page?.close();
  desk?.close();
});

const drawn = (symbol: string) => page.tab.waitForFunction((name) => document.querySelector("#masthead")!.textContent.includes(name) && /\d/.test(document.querySelector("#years")!.textContent), symbol);
const isKept = () => page.tab.waitForFunction(async () => (await caches.has("page")) && !!(await (await caches.open("page")).match("/kept-page")));

test("the page opens without the network, with the stocks it has", async () => {
  await page.open(`${desk.site}#${second}`);
  await drawn(second);
  await page.open(`${desk.site}#${first}`);
  await drawn(first);
  await isKept();
  await page.tab.unrouteAll();
  const rules = () => page.tab.evaluate(async () => (await fetch("/")).headers.get("content-security-policy"));
  const before = await rules();
  const mark = () => page.tab.evaluate(async () => /<meta name="build" content="(\w+)">/.exec(await (await fetch("/")).text())?.[1]);
  const build = await mark();
  assert.ok(build);
  assert.match(before!, /default-src 'self'/);
  desk.close();
  await page.tab.reload();
  await drawn(first);
  await page.tab.waitForFunction(() => document.querySelectorAll("#tablewrap tbody tr").length > 5 && /RS Rating\s*\d/.test(document.querySelector("#ratings")!.textContent));
  assert.equal(await rules(), before);
  assert.equal(await mark(), build);
  await page.tab.evaluate((symbol) => { location.hash = symbol; }, second);
  await drawn(second);
  assert.deepEqual(page.errors, []);
});

test("whoever signs out takes it away", async () => {
  await page.tab.evaluate(async () => {
    localStorage.removeItem("own-person");
    await caches.delete("page");
  });
  await assert.rejects(page.tab.goto(desk.site), /ERR_CONNECTION_REFUSED|ERR_FAILED/);
});
