// What a right-click on the chart offers about alerts, which is fetched after the first visit.
import assert from "node:assert/strict";
import { after, before, test } from "node:test";
import { openBrowser, type Page } from "../../scripts/browser.ts";
import { openDesk, STOCKS } from "./desk.ts";

const { symbol } = STOCKS[0]!;
let desk: Awaited<ReturnType<typeof openDesk>>, page: Page;
before(async () => {
  desk = await openDesk();
  page = await openBrowser(1440, 900);
  page.tab.setDefaultTimeout(20_000);
});
after(async () => {
  await page?.close();
  desk?.close();
});

const alerts = () => page.tab.evaluate(() => (JSON.parse(localStorage.getItem("stock-desk:alerts") ?? "[]") as { symbol: string; kind: string; target: number }[]).map((a) => [a.symbol, a.kind, a.target]));
const menu = () => page.tab.getByRole("menu");
/** On the chart, away from its lines. */
async function rightClick() {
  const { x, y, width, height } = (await page.tab.locator("#chart").boundingBox())!;
  await page.tab.mouse.click(x + width * 0.55, y + height * 0.5, { button: "right" });
}

async function openStock() {
  await page.open(`${desk.site}#${symbol}`);
  await page.tab.waitForSelector("#chartside:not(.waiting) #legend span", { state: "attached" });
}

test("a right-click on the chart offers an alert at that price, which can be typed over", async () => {
  await openStock();
  await rightClick();
  const field = menu().getByLabel("Price ($)");
  assert.ok(Number(await field.inputValue()) > 0);
  await field.fill("123.45");
  await field.press("Enter");
  assert.deepEqual(await alerts(), [[symbol, "price", 123.45]]);
  assert.deepEqual(page.errors, []);
});

test("where that can't be had, it says so at the spot, and works once it can", async () => {
  await page.tab.evaluate(() => localStorage.clear());
  await page.tab.route("**/part-*.js", async (route) => {
    const response = await route.fetch();
    return (await response.text()).includes(" as offerAlerts") ? route.abort() : route.fulfill({ response });
  });
  await page.tab.reload();
  await page.tab.waitForSelector("#chartside:not(.waiting) #legend span", { state: "attached" });
  await rightClick();
  await menu().getByText("The server didn't answer.").waitFor();
  await page.tab.unroute("**/part-*.js");
  await page.tab.keyboard.press("Escape");
  await rightClick();
  await menu().getByLabel("Price ($)").waitFor();
  assert.deepEqual(page.errors, []);
});
