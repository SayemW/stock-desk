// The Layouts in the table's menu come just after the page has opened: saved, chosen and marked as the one in use.
import assert from "node:assert/strict";
import { after, before, test } from "node:test";
import { openBrowser, type Page } from "../../scripts/browser.ts";
import { openDesk } from "./desk.ts";

let desk: Awaited<ReturnType<typeof openDesk>>, page: Page;
before(async () => {
  desk = await openDesk([], { files: true });
  page = await openBrowser(1440, 900);
  page.tab.setDefaultTimeout(20_000);
  page.tab.on("dialog", (dialog) => void dialog.accept("Weeks at a glance"));
  await page.open(desk.site);
});
after(async () => {
  await page?.close();
  desk?.close();
});

const weekly = () => page.tab.evaluate(() => document.querySelector("#timeframes [aria-pressed=true], #timeframes [aria-current=true]")?.textContent ?? "");
const inMenu = async (name: string) => {
  await page.tab.click("#table-button");
  return page.tab.locator("#layouts").getByRole("button", { name, exact: true });
};

test("a layout is saved, marked while in use, and brings its timeframe back", async () => {
  await page.tab.locator("#layouts").waitFor({ state: "attached" });
  await (await inMenu("Save layout…")).click();
  const saved = await inMenu("Weeks at a glance");
  assert.equal(await saved.getAttribute("aria-current"), "true");
  await page.tab.keyboard.press("Escape");
  const first = await weekly();
  await page.tab.locator("#timeframes button", { hasText: first === "W" ? "D" : "W" }).first().click();
  assert.notEqual(await weekly(), first);
  const other = await inMenu("Weeks at a glance");
  assert.equal(await other.getAttribute("aria-current"), null);
  await other.click();
  await page.tab.waitForFunction((was) => document.querySelector("#timeframes [aria-pressed=true], #timeframes [aria-current=true]")?.textContent === was, first);
});

test("the list of indicators is filled when it's opened, within the window, and what is added stays", async () => {
  const list = page.tab.getByRole("dialog", { name: "Indicators", exact: true }), button = page.tab.locator("#indicators > button").first(), adds = list.locator(".adds button");
  await button.click();
  await adds.first().waitFor();
  const before = await list.locator(".row").count();
  await adds.first().click();
  await list.getByRole("button", { name: "Done" }).click();
  await list.locator(".row").nth(before).waitFor();
  const { x, y, width, height } = (await list.boundingBox())!, { innerWidth: w, innerHeight: h } = await page.tab.evaluate(() => ({ innerWidth, innerHeight }));
  assert.ok(x >= 0 && y >= 0 && x + width <= w && y + height <= h);
  await list.locator(".row").nth(before).getByRole("button", { name: /^Remove/ }).click();
  await list.locator(".row").nth(before).waitFor({ state: "detached" });
  await page.tab.keyboard.press("Escape");
});
