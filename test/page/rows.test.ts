// Many rows at once, in a real browser: selecting, flags, lists, copying and Undo.
import assert from "node:assert/strict";
import { after, before, beforeEach, test } from "node:test";
import { openBrowser, type Page } from "../../scripts/browser.ts";
import { openDesk } from "./desk.ts";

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

const row = (symbol: string) => page.tab.locator(`#tablewrap tr[data-symbol="${symbol}"]`);
const said = () => page.tab.locator("#said span").textContent();
const picked = () => page.tab.locator("#tablewrap tr.picked").evaluateAll((rows) => rows.map((r) => (r as HTMLElement).dataset.symbol!));
const symbols = () => page.tab.locator("#tablewrap tbody tr[data-symbol]").evaluateAll((rows) => rows.map((r) => (r as HTMLElement).dataset.symbol!));
const flags = () => page.tab.evaluate(() => JSON.parse(localStorage.getItem("stock-flags") ?? "{}") as Record<string, number>);
const press = (name: string | RegExp) => page.tab.getByRole("menu").getByText(name).click();
const undo = () => page.tab.locator("#said button").click();
/** The table shows these, in this order. */
const until = (wanted: string[]) => page.tab.waitForFunction((all) =>
  [...document.querySelectorAll<HTMLElement>("#tablewrap tbody tr[data-symbol]")].map((r) => r.dataset.symbol).join() === all, wanted.join());

const FIRST = ["NVDA", "AAPL", "MSFT", "AMZN"];
beforeEach(async () => {
  await page.open(`${desk.site}#NVDA`);
  await page.tab.evaluate(() => localStorage.clear());
  await page.tab.reload();
  await row("AMZN").waitFor();
});

test("boxes, Shift, Cmd or Ctrl select rows, and a plain click opens a stock and leaves them selected", async () => {
  await row("NVDA").locator(".pick").click();
  await row("AMZN").locator(".pick").click({ modifiers: ["Shift"] });
  assert.deepEqual(await picked(), FIRST);
  await row("AAPL").click({ modifiers: ["ControlOrMeta"] });
  assert.deepEqual(await picked(), ["NVDA", "MSFT", "AMZN"]);
  await row("AAPL").click();
  await page.tab.waitForFunction(() => location.hash === "#AAPL");
  assert.equal(await page.tab.locator("#selection button").first().textContent(), "3 selected ▾");
  await page.tab.keyboard.press("Escape");
  assert.deepEqual([await picked(), await page.tab.locator("#selection").isVisible()], [[], false]);
  await page.tab.locator("#tablewrap th .pick").click();
  assert.equal((await picked()).length, 12);
  assert.deepEqual(page.errors, []);
});

test("a key and the menu flag all selected rows, and Undo gives each its flag from before", async () => {
  await row("NVDA").click();
  await page.tab.keyboard.press("5");
  await row("NVDA").locator(".pick").click();
  await row("MSFT").click({ modifiers: ["Shift"] });
  await page.tab.keyboard.press("2");
  assert.deepEqual([await said(), await flags()], ["Flag 2 orange on 3 stocks", { NVDA: 2, AAPL: 2, MSFT: 2 }]);
  await undo();
  assert.deepEqual(await flags(), { NVDA: 5 });
  await row("AAPL").click({ button: "right" });
  await press("green");
  assert.deepEqual(await flags(), { NVDA: 3, AAPL: 3, MSFT: 3 });
  // A row beside the selection is meant by itself.
  await row("AMZN").click({ button: "right" });
  await press("red");
  assert.deepEqual([(await flags()).AMZN, await said()], [1, "Flag 1 red on AMZN"]);
  assert.deepEqual(page.errors, []);
});

test("all flags, or those in one colour, are taken off with one click and come back with Undo", async () => {
  await page.tab.evaluate(() => localStorage.setItem("stock-flags", '{"AAPL":1,"MSFT":1,"NVDA":3}'));
  await page.tab.reload();
  await page.tab.locator("#tree").getByText("Lists").click();
  await page.tab.locator("#tree").getByText("All flagged stocks").click();
  await until(["AAPL", "MSFT", "NVDA"]);
  await page.tab.getByText("Remove flags…").click();
  await press("Remove red (2)");
  await until(["NVDA"]);
  await undo();
  await until(["AAPL", "MSFT", "NVDA"]);
  await page.tab.getByText("Remove flags…").click();
  await press("Remove all flags (3)");
  await until([]);
  assert.deepEqual(await flags(), {});
  await undo();
  await until(["AAPL", "MSFT", "NVDA"]);
  assert.deepEqual(page.errors, []);
});

test("selected rows leave the list and come back to their places, and make a new list", async () => {
  const all = await symbols();
  await row("AAPL").locator(".pick").click();
  await row("AMZN").locator(".pick").click();
  await row("AMZN").click({ button: "right" });
  await press("Take off “Watchlist”");
  await until(all.filter((s) => s !== "AAPL" && s !== "AMZN"));
  await undo();
  await until(all);
  await row("AAPL").click({ button: "right" });
  await press("Add to a list…");
  page.tab.once("dialog", (dialog) => void dialog.accept("Best"));
  await press("New list…");
  await page.tab.locator("#said button").waitFor();
  assert.equal(await said(), "New list “Best” with AAPL");
  assert.deepEqual(await symbols(), all, "the table stays as it is");
  await page.tab.locator("#tree").getByText("Best").click();
  await until(["AAPL"]);
  await page.tab.locator("#tree").getByText("Watchlist").click();
  await until(all);
  await undo();
  await page.tab.waitForFunction(() => !document.querySelector("#tree")!.textContent!.includes("Best"));
  assert.deepEqual(page.errors, []);
});

test("an alert is set on all selected rows and taken off by Undo", async () => {
  const alerts = () => page.tab.evaluate(() => (JSON.parse(localStorage.getItem("stock-desk:alerts") ?? "[]") as { symbol: string; kind: string }[]).map((a) => `${a.symbol} ${a.kind}`));
  await row("NVDA").locator(".pick").click();
  await row("MSFT").locator(".pick").click({ modifiers: ["Shift"] });
  await row("AAPL").click({ button: "right" });
  await press("Set an alert…");
  assert.equal(await page.tab.locator(".menu .at-price").count(), 0, "no one price for many stocks");
  await press("At its 50-day average");
  assert.equal(await said(), "Alert at the 50-day average on 3 stocks");
  assert.deepEqual(await alerts(), ["NVDA sma50", "AAPL sma50", "MSFT sma50"]);
  await page.tab.keyboard.press("Escape");
  await undo();
  assert.deepEqual(await alerts(), []);
  await row("AMZN").click({ button: "right" });
  await press("Set an alert…");
  await page.tab.locator(".menu .at-price input").fill("1,234.5");
  await page.tab.keyboard.press("Enter");
  assert.equal(await said(), "Alert at 1234.50 on AMZN");
  assert.deepEqual(await alerts(), ["AMZN price"]);
  assert.deepEqual(page.errors, []);
});

test("industry groups aren't stocks: no boxes, no menu and no flags", async () => {
  await row("NVDA").locator(".pick").click();
  await page.tab.locator("#tree").getByText("Reports").click();
  await page.tab.locator("#tree").getByText("Industry groups").click();
  const group = page.tab.locator("#tablewrap tbody tr[data-symbol]").first();
  await page.tab.waitForFunction(() => document.querySelector("#tablewrap th")?.textContent?.startsWith("Rank"));
  await group.waitFor();
  assert.deepEqual([await page.tab.locator(".pick").count(), await page.tab.locator("#selection").isVisible()], [0, false]);
  await group.click({ button: "right" });
  assert.equal(await page.tab.locator(".menu:popover-open").count(), 0);
  await group.click({ modifiers: ["Shift"] });
  assert.deepEqual([await picked(), await flags()], [[], {}]);
  assert.deepEqual(page.errors, []);
});
