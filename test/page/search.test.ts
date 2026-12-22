// Typing anywhere on the page goes into the search: `npm run test:page`.
import assert from "node:assert/strict";
import { after, before, test } from "node:test";
import { openBrowser, type Page } from "../../scripts/browser.ts";
import { openDesk, STOCKS } from "./desk.ts";

const [first, second, third] = STOCKS.map((s) => s.symbol) as [string, string, string];
let desk: Awaited<ReturnType<typeof openDesk>>, page: Page;
before(async () => {
  desk = await openDesk();
  page = await openBrowser(1440, 900);
  page.tab.setDefaultTimeout(20_000);
  await page.open(`${desk.site}#${first}`);
  await titled(first);
});
after(async () => {
  await page?.close();
  desk?.close();
});

const titled = (symbol: string) => page.tab.waitForFunction((s) => document.querySelector("#title")?.textContent?.startsWith(`${s} `), symbol);
const inSearch = () => page.tab.locator("#search input").inputValue();
const cursorIn = (of: string) => page.tab.evaluate((o) => document.activeElement === document.querySelector(o), of);

test("letters typed on the page search, and Enter opens the stock however fast it comes", async () => {
  await page.tab.keyboard.type(second.toLowerCase());
  assert.equal(await inSearch(), second.toLowerCase());
  await page.tab.keyboard.press("Enter");
  await titled(second);
  assert.equal(await inSearch(), "");
  // The arrows step through the table again.
  assert.equal(await cursorIn("#search input"), false);
});

test("a letter takes the place of what was left in the search", async () => {
  await page.tab.keyboard.type("xy");
  await page.tab.keyboard.press("Escape");
  await page.tab.keyboard.type("Q");
  assert.equal(await inSearch(), "Q");
  await page.tab.keyboard.press("Escape");
  await page.tab.keyboard.press("/");
  await page.tab.keyboard.type("z");
  assert.equal(await inSearch(), "z");
  await page.tab.keyboard.press("Escape");
});

test("with Ctrl or Alt, in an open menu and in another field, letters stay out of the search", async () => {
  await page.tab.locator("#search input").fill("");
  await page.tab.locator("#search input").blur();
  for (const keys of ["Control+b", "Alt+b"]) await page.tab.keyboard.press(keys);
  assert.equal(await cursorIn("#search input"), false);
  await page.tab.locator("#more-button").click();
  await page.tab.keyboard.press("b");
  assert.equal(await cursorIn("#search input"), false);
  await page.tab.keyboard.press("Escape");
  // Wherever the button is just now: the editor counts here.
  await page.tab.locator("#screens").dispatchEvent("click");
  // It opens once the measures are there, and empties its search then.
  await page.tab.locator("#measure-search").waitFor();
  await page.tab.locator("#measure-search").pressSequentially("eps");
  assert.equal(await page.tab.locator("#measure-search").inputValue(), "eps");
  assert.equal(await inSearch(), "");
  assert.deepEqual(page.errors, []);
});

test("Enter on text not answered yet: more typed or Escape before the answer, and no stock opens", async () => {
  await page.tab.keyboard.press("Escape");
  await page.tab.locator("#cancel-screen").click();
  let held: Map<string, () => void> | null = new Map();
  const search = page.tab.locator("#search input"), matches = page.tab.locator("#search li");
  const title = await page.tab.locator("#title").textContent();
  await search.fill(first.toLowerCase());
  await matches.first().waitFor();
  await page.tab.route("**/search?q=*", async (route) => {
    const text = new URL(route.request().url()).searchParams.get("q")!;
    await new Promise<void>((go) => { if (held) held.set(text, go); else go(); });
    await route.continue();
  });
  /** Lets the answers through once that text's is held, and waits until the page has dealt with it. */
  const release = async (text: string) => {
    for (let i = 0; !held!.has(text) && i < 250; i++) await page.tab.waitForTimeout(20);
    const answered = page.tab.waitForResponse((r) => r.url().endsWith(`?q=${text}`));
    for (const go of held!.values()) go();
    held!.clear();
    await (await answered).finished();
    await page.tab.evaluate(() => new Promise((done) => requestAnimationFrame(() => setTimeout(done, 50))));
  };

  await search.fill(third);
  await page.tab.keyboard.press("Enter");
  await page.tab.keyboard.type("q");
  await release(`${third}q`);
  assert.equal(await inSearch(), `${third}q`);
  assert.equal(await page.tab.locator("#title").textContent(), title);

  await search.fill(third);
  await page.tab.keyboard.press("Enter");
  await page.tab.keyboard.press("Escape");
  await release(third);
  assert.equal(await page.tab.locator("#title").textContent(), title);
  assert.equal(await matches.count(), 0);

  await search.fill(third);
  await page.tab.keyboard.press("Enter");
  const waiting = held;
  held = null;
  for (const go of waiting.values()) go();
  await titled(third);
  assert.deepEqual(page.errors, []);
});
