// Going from one stock to another while the pointer rests on the chart: `npm run test:page`.
import assert from "node:assert/strict";
import { after, before, test } from "node:test";
import { isSession } from "../../src/shared/calendar.ts";
import { openBrowser, type Page } from "../../scripts/browser.ts";
import { openDesk, STOCKS } from "./desk.ts";
import { hosted } from "./hosted.ts";

const symbols = STOCKS.map((s) => s.symbol), [long, middling, short, newest, other] = symbols as [string, string, string, string, string];
const lengths = { [middling]: 440, [short]: 150, [newest]: 20 };
let desk: Awaited<ReturnType<typeof openDesk>>, page: Page;
/** Bars of five minutes over the last sessions, as many of them as the stock has. */
function minutesOf(symbol: string) {
  const bars: { at: number; open: number; high: number; low: number; close: number; volume: number }[] = [];
  const count = { [short]: 60, [newest]: 10 }[symbol] ?? 300;
  for (let day = Date.now() - 86_400_000; bars.length < count; day -= 86_400_000) {
    const date = new Date(day).toISOString().slice(0, 10);
    if (!isSession(date)) continue;
    const opens = Date.parse(`${date}T15:00:00Z`) / 1000;
    for (let i = 59; i >= 0 && bars.length < count; i--) bars.unshift({ at: opens + i * 300, open: 20, high: 20.2 + i / 100, low: 19.8, close: 20 + i / 100, volume: 1000 + i });
  }
  return { symbol, every: 5, previousClose: 20, bars, fetchedAt: new Date().toISOString() };
}
before(async () => {
  desk = await openDesk([], { files: true, lengths });
  page = await openBrowser(1440, 900);
  page.tab.setDefaultTimeout(20_000);
  await hosted(page, desk.site);
  await page.tab.route("**/api/intraday/**", (route) => route.fulfill({ json: minutesOf(decodeURIComponent(new URL(route.request().url()).pathname.split("/").at(-1)!)) }));
  await page.open(`${desk.site}#${long}`);
  await opened(long);
  // The library takes a mouse's move within half a second of the start for a finger's.
  await page.tab.waitForFunction(() => performance.now() > 1000);
});
after(async () => {
  await page?.close();
  desk?.close();
});

const settled = () => page.tab.evaluate(() => new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(() => requestAnimationFrame(done)))));
async function opened(symbol: string) {
  await page.tab.waitForFunction((s) => document.querySelector("#title")?.textContent?.startsWith(`${s} `) && document.querySelector("#chartside:not(.waiting)") && document.querySelector("#years tbody td"), symbol);
  await settled();
}
async function open(symbol: string) {
  await page.tab.evaluate((s) => { location.hash = `#${s}`; }, symbol);
  await opened(symbol);
}
/** What is drawn, without the tools and the figures over it. */
const look = async () => (await page.tab.locator("#chartside").screenshot({ style: "#charttools, #block { visibility: hidden }" })).toString("base64");
/** The same once nothing more comes: what follows the prices is drawn as it arrives. */
async function calm() {
  let before = await look();
  for (;;) {
    await page.tab.waitForTimeout(120);
    const now = await look();
    if (now === before) return now;
    before = now;
  }
}
/** Whether it comes to look like this: on a slow computer the last of it is drawn a moment later. */
async function becomes(picture: string) {
  for (const end = Date.now() + 5000; Date.now() < end; await page.tab.waitForTimeout(50)) if (await look() === picture) return true;
  return false;
}
const away = () => page.tab.mouse.move(5, 5);
/** On an earnings mark of the stock shown. Its card, opened by the keys, is just above it, in the middle. */
async function mark() {
  const card = page.tab.locator("#earnings-card");
  await page.tab.locator("#earnings-keys").focus();
  for (let i = 0; i < 2; i++) await page.tab.keyboard.press("ArrowLeft");
  await card.waitFor();
  const { x, y, width, height } = (await card.boundingBox())!;
  await page.tab.keyboard.press("Escape");
  await card.waitFor({ state: "hidden" });
  return [x + width / 2, y + height + 14] as const;
}

/** On the prices, on the volume, on the figures, and on the prices' room after the latest bar. */
async function places() {
  const { x, y, width, height } = (await page.tab.locator("#chartside").boundingBox())!;
  return [[0.4, 0.45], [0.75, 0.3], [0.7, 0.75], [0.8, 0.93], [0.935, 0.5]].map(([right, down]) => [x + width * right!, y + height * down!] as const);
}

/** Goes from long to short and back with the pointer at each place, and compares with the same stocks opened without it. */
async function resting() {
  await away();
  const alone = new Map<string, string>();
  for (const symbol of [middling, short, newest, long]) {
    await open(symbol);
    alone.set(symbol, await calm());
  }
  for (const [i, place] of (await places()).entries()) for (const symbol of i ? [short, long] : [middling, long, newest, long, short, long]) {
    await page.tab.mouse.move(...place);
    await open(symbol);
    const where = `${symbol} with the pointer at ${place.map(Math.round).join(", ")}`;
    assert.deepEqual(page.errors, [], where);
    const left = await look();
    await page.tab.mouse.move(place[0] + 1, place[1]);
    await page.tab.mouse.move(...place);
    await settled();
    const moved = await look();
    if (left !== moved) {
      // Seen too early, or never there without a move: once more, now that it's known what is to come.
      await open(symbol === long ? short : long);
      await open(symbol);
      assert.ok(await becomes(moved), `${where}: the lines under the pointer are there without moving it`);
    }
    await away();
    assert.ok(await becomes(alone.get(symbol)!), `${where}: the chart is this stock's`);
  }
}

test("the card of an earnings mark is never that of the stock before", async () => {
  await open(long);
  const place = await mark(), card = page.tab.locator("#earnings-card");
  const said = async () => ((await card.isVisible()) ? card.textContent() : null);
  await page.tab.mouse.move(...place);
  await card.waitFor();
  const own = await said();
  for (const symbol of [middling, long, short, long, other, long]) {
    await open(symbol);
    await calm();
    const now = await said();
    if (symbol !== long) assert.notEqual(now, own, symbol);
    await page.tab.mouse.move(place[0] + 1, place[1]);
    await page.tab.mouse.move(...place);
    await settled();
    assert.equal(now, await said(), `${symbol}: as after a move`);
    if (symbol === long) assert.equal(now, own);
  }
  await away();
});

for (const timeframe of ["D", "W", "M"]) test(`another stock is drawn whole under a resting pointer: ${timeframe}`, async () => {
  await page.tab.locator(`#timeframes [data-t="${timeframe}"]`).click();
  await resting();
});

test("the same within the day", async () => {
  await page.tab.locator("#minutes-button").click();
  await page.tab.locator('#timeframes [data-t="5"]').click();
  await page.tab.waitForSelector("#chartside.within");
  await resting();
  await page.tab.locator('#timeframes [data-t="D"]').click();
});

test("the same as candles, with indicators and another stock compared", async () => {
  await page.tab.locator("#type button").nth(1).click();
  const adds = page.tab.getByRole("dialog", { name: "Indicators", exact: true }).locator(".adds button");
  await page.tab.locator("#indicators > button").first().click();
  for (const name of ["Simple average", "RSI"]) {
    await adds.filter({ hasText: name }).click();
    await page.tab.getByRole("button", { name: "Done" }).click();
  }
  await page.tab.keyboard.press("Escape");
  await page.tab.locator("#compare button").first().click();
  await page.tab.locator("#compare input").fill(other);
  await page.tab.locator("#compare input").press("Enter");
  await page.tab.waitForFunction((s) => document.querySelector("#legend")!.textContent!.includes(s), other);
  await page.tab.keyboard.press("Escape");
  await resting();
});

test("a stock that can't be drawn leaves no chart of the one before, and the next is there again", async () => {
  const side = page.tab.locator("#chartside");
  await away();
  await open(long);
  assert.equal(await side.isVisible(), true);
  // The view is put in its place after the bars are drawn, and before what is compared.
  await page.tab.evaluate((s) => {
    const own = Storage.prototype.getItem;
    Storage.prototype.getItem = function (key) {
      if (!key.endsWith("bar-width")) return own.call(this, key);
      Storage.prototype.getItem = own;
      throw new Error("No width");
    };
    location.hash = `#${s}`;
  }, middling);
  await page.tab.waitForSelector("#chartside.none", { state: "attached" });
  assert.equal(await side.isVisible(), false);
  assert.match(page.errors.join(), /No width/);
  page.errors.length = 0;
  await open(short);
  assert.equal(await side.isVisible(), true);
  assert.deepEqual(page.errors, []);
});
