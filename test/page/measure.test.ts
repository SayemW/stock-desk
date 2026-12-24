// Measuring on the chart: `npm run test:page`. PICTURES names a folder for what it looks like.
import assert from "node:assert/strict";
import { after, before, test } from "node:test";
import { openBrowser, type Page } from "../../scripts/browser.ts";
import { openDesk, STOCKS } from "./desk.ts";

const [first, second] = STOCKS.map((s) => s.symbol) as [string, string];
let desk: Awaited<ReturnType<typeof openDesk>>, page: Page;
before(async () => {
  desk = await openDesk();
  page = await openBrowser(1440, 900);
  page.tab.setDefaultTimeout(20_000);
  // Two made-up sessions of five minutes each.
  const start = Date.UTC(2026, 11, 21, 14, 30) / 1000;
  const bars = [0, 86_400].flatMap((day) => Array.from({ length: 78 }, (_, i) => {
    const close = 50 + 2 * Math.sin((i + day / 3600) / 9);
    return { at: start + day + i * 300, open: close - 0.05, high: close + 0.1, low: close - 0.1, close, volume: 20_000 + 100 * i };
  }));
  await page.tab.route("**/api/intraday/**", (route) => route.fulfill({ json: { symbol: first, every: 5, previousClose: 50, bars, fetchedAt: "" } }));
  await page.open(`${desk.site}#${first}`);
  await page.tab.waitForFunction((s) => document.querySelector("#title")?.textContent?.startsWith(`${s} `) && /Composite\s*\d/.test(document.querySelector("#ratings")!.textContent!), first);
});
const isReady = () => page.tab.waitForFunction(() => document.querySelector<HTMLElement>("#chartside")!.style.getPropertyValue("--block"));
after(async () => {
  await page?.close();
  desk?.close();
});

const hint = () => page.tab.locator("#ruler span").textContent();
const picture = async (name: string) => { if (process.env.PICTURES) await page.tab.locator("#chartside").screenshot({ path: `${process.env.PICTURES}/${name}.png` }); };
/** The chart without a pointer on it, once it's drawn, and without the buttons over it, which show what was pressed. */
async function look(of = "#chart") {
  await page.tab.mouse.move(5, 5);
  await page.tab.evaluate(() => new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done))));
  return (await page.tab.locator(of).screenshot({ style: "#charttools { visibility: hidden }" })).toString("base64");
}
/** Two places on the prices. */
async function places(of = "#chart") {
  const { x, y, width, height } = (await page.tab.locator(of).boundingBox())!;
  return { low: [x + width * 0.55, y + height * 0.5] as const, high: [x + width * 0.75, y + height * 0.3] as const };
}

test("the button measures on a page that has only just opened", async () => {
  await page.tab.locator("#ruler button").click();
  await page.tab.waitForFunction(() => document.querySelector("#ruler span")!.textContent === "Click where to begin");
  await page.tab.keyboard.press("Escape");
  assert.equal(await hint(), "");
  await isReady();
});

test("Shift and a click begins, a second one keeps the box, the next takes it away, and the chart stays", async () => {
  const { mouse, keyboard } = page.tab, { low, high } = await places(), before = await look();
  await keyboard.down("Shift");
  await mouse.click(...low);
  await keyboard.up("Shift");
  assert.equal(await hint(), "Click where to end");
  await mouse.move(...high);
  await mouse.wheel(0, 300);
  await mouse.click(...high);
  assert.equal(await hint(), "");
  const box = await look();
  await picture("up");
  assert.notEqual(box, before);
  await mouse.move(...low);
  assert.equal(await look(), box, "it stays with the pointer elsewhere");
  await mouse.click(...low);
  assert.equal(await look(), before);
});

test("dragging measures too, and Escape ends it", async () => {
  const { mouse, keyboard } = page.tab, { low, high } = await places(), before = await look();
  await page.tab.locator("#ruler button").click();
  assert.equal(await hint(), "Click where to begin");
  await mouse.move(...high);
  await mouse.down();
  await mouse.move(...low, { steps: 5 });
  await mouse.up();
  assert.equal(await hint(), "");
  assert.notEqual(await look(), before);
  await picture("down");
  await keyboard.press("Escape");
  assert.equal(await look(), before);
  await page.tab.locator("#ruler button").click();
  await keyboard.press("Escape");
  assert.equal(await hint(), "");
});

test("a drawing tool and the ruler take turns, and another stock ends it", async () => {
  const { mouse } = page.tab, { low, high } = await places(), line = page.tab.locator("#draw button").first(), ruler = page.tab.locator("#ruler button");
  await ruler.click();
  await line.click();
  assert.deepEqual([await ruler.getAttribute("aria-pressed"), await line.getAttribute("aria-pressed")], ["false", "true"]);
  await ruler.click();
  assert.deepEqual([await ruler.getAttribute("aria-pressed"), await line.getAttribute("aria-pressed")], ["true", "false"]);
  await mouse.click(...low);
  await mouse.move(...high);
  await page.tab.locator(`#tablewrap tr[data-symbol="${second}"]`).click();
  await page.tab.waitForFunction((s) => document.querySelector("#title")!.textContent!.startsWith(`${s} `) && !document.querySelector("#ruler span")!.textContent, second);
  await page.tab.locator(`#tablewrap tr[data-symbol="${first}"]`).click();
  await page.tab.waitForFunction((s) => document.querySelector("#title")!.textContent!.startsWith(`${s} `), first);
});

test("within the day, and by two touches", async () => {
  await page.tab.locator("#minutes-button").click();
  await page.tab.locator('#minutes [data-t="5"]').click();
  await page.tab.waitForFunction(() => /[AP]M ET/.test(document.querySelector("#legend")!.textContent!));
  const before = await look(".intraday"), { low, high } = await places(".intraday");
  const tools = await page.tab.context().newCDPSession(page.tab);
  const tap = async ([x, y]: readonly [number, number]) => {
    await tools.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [{ x, y }] });
    await tools.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
  };
  await page.tab.locator("#ruler button").click();
  await tap(low);
  assert.equal(await hint(), "Click where to end");
  await tap(high);
  assert.equal(await hint(), "");
  assert.notEqual(await look(".intraday"), before);
  await picture("within");
  await tap(low);
  assert.equal(await look(".intraday"), before);
  assert.deepEqual(page.errors, []);
});

const minutes = () => page.tab.locator(".intraday canvas").count();
const status = () => page.tab.locator("#status").textContent();

test("a page left at five minutes opens with that chart", async () => {
  assert.equal(await page.tab.evaluate(() => localStorage.getItem("timeframe")), "5");
  await page.tab.reload();
  await page.tab.waitForFunction(() => document.querySelector("#chartside:not(.waiting) .intraday canvas") && /[AP]M ET/.test(document.querySelector("#legend")!.textContent!));
  assert.equal(await status(), "");
  assert.deepEqual(page.errors, []);
});

test("where its script can't be had, the page says so and shows it by itself once it can", async () => {
  let refused = 0;
  await page.tab.route("**/part-*.js", async (route) => {
    const response = await route.fetch();
    if (refused || !(await response.text()).includes(" as setupPrinting")) return route.fulfill({ response });
    refused++;
    return route.abort();
  });
  await page.tab.reload();
  await page.tab.waitForFunction(() => document.querySelector("#status")!.textContent === "The chart by minutes can't be had now");
  assert.equal(refused, 1);
  assert.equal(await minutes(), 0);
  await page.tab.waitForFunction(() => document.querySelector("#chartside:not(.waiting) .intraday canvas"));
  assert.equal(await status(), "");
});
