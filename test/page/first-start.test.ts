// The first download, with closes for all stocks and full days for some: `npm run test:page`. PICTURES names a folder for what it looks like.
import assert from "node:assert/strict";
import { after, before, test } from "node:test";
import { openBrowser, type Page } from "../../scripts/browser.ts";
import type { Arriving } from "../../src/shared/arriving.ts";
import type { TableValues } from "../../src/shared/measure-types.ts";
import { openDesk, STOCKS } from "./desk.ts";

let desk: Awaited<ReturnType<typeof openDesk>>, page: Page;
const [whole, waiting] = STOCKS.map((s) => s.symbol) as [string, string];
const coming = (what: Arriving["what"], more: Partial<Arriving> = {}): Arriving => ({ what, from: null, minutes: null, again: null, done: 2400, of: 5913, ...more });
/** What the server says is on its way, and whether it's at work. */
let arriving: Arriving | null = coming("first", { minutes: 3 });

/** Whether the server's answers have the highest price where the lowest was. */
let turned = false;

before(async () => {
  desk = await openDesk();
  page = await openBrowser(1440, 900);
  page.tab.setDefaultTimeout(20_000);
  await page.tab.route("**/api/status", async (route) => {
    const status = await (await route.fetch()).json();
    await route.fulfill({ json: { ...status, looking: true, running: arriving?.what === "days", arriving } });
  });
  await page.tab.route("**/api/values", async (route) => {
    const found = (await (await route.fetch()).json()) as TableValues;
    if (turned) return route.fulfill({ json: { ...found, rows: found.rows.map((row) => ({ ...row, values: { ...row.values, price: 1000 - Number(row.values.price) } })) } });
    const rows = found.rows.map((row) => (row.symbol === waiting ? { ...row, closesOnly: true, before: null, values: { ...row.values, volumeVsAverage: null, offHigh: null } } : row));
    await route.fulfill({ json: { ...found, rows } });
  });
  await page.open(`${desk.site}#${whole}`);
});
after(async () => {
  await page?.close();
  desk?.close();
});

const sign = () => page.tab.locator("#late");
const says = (text: string) => page.tab.waitForFunction((wanted) => { const box = document.querySelector<HTMLElement>("#late")!; return box.innerText.trim().split("\n")[0] === wanted; }, text);
/** Nothing is on its way: the line about the ratings has the place again, whatever it says at this hour (data-status.test.ts). */
const rests = () => page.tab.waitForFunction(() => /^(Live|Waiting for new prices|Up to date|New ratings|Taking longer|Today|Ratings|Figures|Company|\w{3}'s)/.test(document.querySelector<HTMLElement>("#late > span")!.textContent!));
const picture = async (name: string) => { if (process.env.PICTURES) await page.tab.screenshot({ path: `${process.env.PICTURES}/${name}.png`, clip: { x: 0, y: 0, width: page.tab.viewportSize()!.width, height: 96 } }); };
const read = () => page.tab.locator("#late-said").textContent();

test("the first prices have a sign with the time left, and are told as ready for a moment", async () => {
  await says("Getting prices, about 3 min left");
  assert.equal(await read(), "Getting prices");
  assert.match((await sign().getAttribute("title"))!, /^Closing prices of 2,400 of 5,913 stocks are there/);
  assert.ok(await page.tab.locator("#late s").evaluate((line) => line.getBoundingClientRect().width / line.parentElement!.getBoundingClientRect().width) > 0.35);
  await picture("1-first");
  arriving = coming("first", { minutes: 2, done: 3900 });
  await says("Getting prices, about 2 min left");
  assert.equal(await read(), "Getting prices", "not each minute");
  arriving = coming("days", { minutes: 33, done: 1240 });
  await says("Prices ready");
  assert.equal(await read(), "Prices ready");
  await picture("4-ready");
  await rests();
});

test("a dash in the table says that it's still loading, and the menu how long that takes", async () => {
  const cells = (symbol: string) => page.tab.locator(`#tablewrap tr[data-symbol="${symbol}"] td[title="Still loading"]`);
  await cells(waiting).first().waitFor();
  assert.deepEqual([await cells(waiting).count(), await cells(whole).count()], [2, 0]);
  assert.match((await page.tab.locator("#download").textContent())!, /^Downloading all stocks: .*, about 33 min left/);
  assert.deepEqual(page.errors, []);
});

test("days away, no connection and no answer each have their words, and what follows comes by itself", async () => {
  arriving = coming("behind", { from: "2026-12-15", minutes: 2 });
  await says("Catching up from 15 Dec, about 2 min left");
  await page.tab.locator('#tablewrap td[title="Still loading"]').first().waitFor();
  await picture("2-behind");
  arriving = null;
  await rests();
  arriving = coming("refused", { from: "2026-12-22", again: "2026-12-23T19:15:00Z" });
  await says("Prices from 22 Dec, trying again at 2:15 PM ET");
  await picture("6-refused");
  arriving = coming("offline", { from: "2026-12-22" });
  await says("Offline, prices from 22 Dec");
  await picture("5-offline");
  arriving = null;
  await rests();
});

test("the browser's own word that it's offline is enough, and one of a moment isn't told", async () => {
  await page.tab.evaluate(() => { Object.defineProperty(navigator, "onLine", { value: false, configurable: true }); dispatchEvent(new Event("offline")); });
  assert.ok(!(await sign().textContent())!.startsWith("Offline"));
  await page.tab.waitForFunction(() => document.querySelector<HTMLElement>("#late")!.innerText.startsWith("Offline, prices from"));
  await page.tab.evaluate(() => { Object.defineProperty(navigator, "onLine", { value: true, configurable: true }); dispatchEvent(new Event("online")); });
  await rests();
});

test("on a narrow window its words are shorter, and the search and the date keep their places", async () => {
  arriving = null;
  await page.tab.waitForFunction(() => document.querySelector("#today")!.textContent !== "");
  await rests();
  for (const width of [1180, 1024, 820]) {
    await page.tab.setViewportSize({ width, height: 900 });
    const places = () => page.tab.evaluate(() => ["#search", "#timeframes", "#today", "#more-button"].map((id) => { const { left, right } = document.querySelector(id)!.getBoundingClientRect(); return [left, right].map(Math.round); }));
    const wide = () => page.tab.evaluate(() => document.documentElement.scrollWidth), before = await places(), wideBefore = await wide();
    arriving = coming("behind", { from: "2026-12-15", minutes: 2 });
    await (width > 900 ? says("Catching up") : page.tab.locator("#late svg").waitFor());
    await picture(`narrow-${width}`);
    assert.deepEqual(await places(), before, `${width}`);
    assert.equal(await wide(), wideBefore, `${width}`);
    arriving = coming("refused", { from: "2026-12-22", again: "2026-12-23T19:15:00Z" });
    await page.tab.waitForFunction(() => document.querySelector("#late-said")!.textContent!.startsWith("Prices from 22 Dec"));
    await picture(`narrow-${width}-old`);
    assert.deepEqual(await places(), before, `${width}, old prices`);
    arriving = null;
    await rests();
  }
  await page.tab.setViewportSize({ width: 1440, height: 900 });
});

test("with reduced motion the arrow stands still", async () => {
  arriving = coming("behind", { from: "2026-12-15" });
  await says("Catching up from 15 Dec");
  const turns = () => page.tab.locator("#late svg").evaluate((icon) => getComputedStyle(icon).animationName);
  assert.equal(await turns(), "turn");
  await page.tab.emulateMedia({ reducedMotion: "reduce" });
  assert.equal(await turns(), "none");
  await page.tab.emulateMedia({ reducedMotion: null });
});

test("new figures don't move a sorted table's rows under the pointer", async () => {
  const order = () => page.tab.locator("#tablewrap tbody tr[data-symbol]").evaluateAll((rows) => rows.map((row) => (row as HTMLElement).dataset.symbol));
  const cell = page.tab.locator("#tablewrap tbody tr[data-symbol] td").first();
  await page.tab.locator("#tablewrap th", { hasText: "Price" }).first().click();
  const before = await order();
  await cell.hover();
  turned = true;
  const isNew = () => page.tab.waitForFunction(([symbol]) => document.querySelector(`#tablewrap tr[data-symbol="${symbol}"] td[title="Still loading"]`) === null, [waiting]);
  await isNew();
  assert.deepEqual(await order(), before);
  await page.tab.locator("#search input").hover();
  await page.tab.waitForFunction((first) => document.querySelector<HTMLElement>("#tablewrap tbody tr[data-symbol]")!.dataset.symbol !== first, before[0]);
  assert.deepEqual(await order(), before.toReversed());
  turned = false;
  arriving = null;
  assert.deepEqual(page.errors, []);
});

test("the window for the columns opens, and what is chosen there is in the table", async () => {
  await page.tab.evaluate(() => document.querySelector<HTMLButtonElement>("#columns")!.click());
  const editor = page.tab.locator("#column-editor");
  await editor.getByLabel("Find a column").fill("beta");
  await editor.getByRole("checkbox").first().check();
  await editor.getByRole("button", { name: "Save" }).click();
  await page.tab.locator("#tablewrap th", { hasText: "Beta" }).waitFor();
  assert.deepEqual(page.errors, []);
});
