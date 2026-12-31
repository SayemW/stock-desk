// Each side panel with a stock, an index and a group on the chart: `npm run test:page`.
import assert from "node:assert/strict";
import { after, before, test } from "node:test";
import { openBrowser, type Page } from "../../scripts/browser.ts";
import { groupSymbol } from "../../src/shared/industry.ts";
import { openDesk, STOCKS } from "./desk.ts";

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

const PANELS = ["alerts", "industry", "checklist", "numbers", "owners", "technical", "news", "notes", "market"];

/** What each panel says once it's done. */
async function textsOf(symbol: string): Promise<Record<string, string>> {
  await page.open(`${desk.site}#${symbol}`);
  await page.tab.waitForFunction(() => document.querySelector("#legend")?.textContent && !document.querySelector("#title")!.textContent!.includes("…"));
  const texts: Record<string, string> = {};
  for (const id of PANELS) {
    await page.tab.locator(`#strip [data-panel="${id}"]`).click();
    await page.tab.waitForFunction((title) => {
      const panel = document.querySelector<HTMLElement>("#panel")!, [header, ...rest] = panel.children;
      return header?.textContent!.toLowerCase().startsWith(title) && rest.length > 0 && !panel.querySelector(".leaving, .coming") && rest.some((r) => r.textContent) && !/…$/m.test(panel.innerText);
    }, id);
    texts[id] = await page.tab.locator("#panel").innerText();
  }
  return texts;
}

const RAW = /not found|No US stock|undefined|\bNaN\b|\[object|\berror\b/i;

test("every panel has something to say of a stock, an index and a group, and none shows a raw error", async () => {
  const group = groupSymbol("Computers and hardware");
  for (const symbol of [STOCKS[0]!.symbol, "^GSPC", group]) {
    const texts = await textsOf(symbol);
    for (const [id, text] of Object.entries(texts)) assert.doesNotMatch(text, RAW, `${symbol}, ${id}`);
    assert.match(texts.checklist!, symbol.startsWith("^") ? /Choose a stock/ : /\d of \d+ met/i, symbol);
    if (symbol === group) assert.match(texts.news!, /one of its stocks/);
  }
  assert.deepEqual(page.errors, []);
});

test("the checklist says what a screen goes without also where the figures can't be had", async () => {
  await page.open(`${desk.site}#${STOCKS[0]!.symbol}`);
  await page.tab.evaluate(() => {
    localStorage.setItem("stock-desk:screens", JSON.stringify([{ id: "mine", name: "Mine", folder: "F", rules: [{ measure: "price", min: 1 }], resting: [{ measure: "steadiness", min: 1 }] }]));
    localStorage.setItem("checklist", "mine");
  });
  const said = page.tab.locator("#panel [aria-live]");
  for (const fails of [false, true]) {
    if (fails) await page.tab.route("**/api/values/**", (route) => route.fulfill({ status: 503, json: { error: "Not now" } }));
    await page.tab.reload();
    // The first time another panel is open, and after that this one is again.
    if (!fails) await page.tab.locator('#strip [data-panel="checklist"]').click();
    await said.filter({ hasText: fails ? "Not now" : "1 of 1 met" }).waitFor();
    assert.match(await said.innerText(), /found without that rule/);
  }
  await page.tab.unroute("**/api/values/**");
  await page.tab.evaluate(() => { localStorage.removeItem("stock-desk:screens"); localStorage.removeItem("checklist"); });
});

test("a margin of the fiscal year is named as such in the table, the numbers and the checklist, and one of the quarter isn't; the numbers say which day the shares are from", async () => {
  const [first, second] = STOCKS.map((s) => s.symbol) as [string, string], ofYear = "year:netMargin";
  await page.tab.route("**/api/values", async (route) => {
    const answer = await (await route.fetch()).json() as { rows: { symbol: string; values: Record<string, unknown> }[] };
    for (const { symbol, values } of answer.rows) Object.assign(values, { netMargin: 44.6 }, symbol === first && { [ofYear]: true });
    await route.fulfill({ json: answer });
  });
  await page.tab.route("**/api/values/*", async (route) => {
    const answer = await (await route.fetch()).json() as { values: object };
    await route.fulfill({ json: { ...answer, values: { ...answer.values, netMargin: 44.6, ...(route.request().url().endsWith(first) && { [ofYear]: true }) } } });
  });
  await page.tab.route("**/api/company/*", async (route) => route.fulfill({ json: { ...await (await route.fetch()).json() as object, netMargin: 44.6, ...(route.request().url().endsWith(first) ? { isYearMargin: true, sharesDay: { day: "2026-11-02" } } : { sharesDay: { day: "2026-06-30", isYahoo: true } }) } }));
  await page.tab.evaluate(() => {
    localStorage.setItem("stock-columns", JSON.stringify({ visible: ["symbol", "netMargin", "price"], locked: ["symbol"] }));
    localStorage.setItem("stock-desk:screens", JSON.stringify([{ id: "mine", name: "Mine", folder: "F", rules: [{ measure: "netMargin", min: 10 }] }]));
    localStorage.setItem("checklist", "mine");
  });
  const panel = page.tab.locator("#panel");
  // A click on the one that is open would close it.
  const opens = async (id: string) => { if (!(await panel.innerText()).toLowerCase().startsWith(id)) await page.tab.locator(`#strip [data-panel="${id}"]`).click(); };
  for (const [symbol, text, under, shares] of [
    [first, "FY 44.6%", "Last fiscal year", "Shares from the report filed 2 Nov 2026"], [second, "44.6%", "Latest quarter", "Shares as of 30 Jun 2026, from Yahoo"],
  ] as const) {
    await page.open(`${desk.site}?${symbol}#${symbol}`);
    const cell = page.tab.locator(`#tablewrap tr[data-symbol="${symbol}"] > *`).filter({ hasText: "44.6" });
    await cell.waitFor();
    assert.deepEqual([await cell.innerText(), /fiscal year/.test((await cell.getAttribute("title"))!)], [text, symbol === first]);
    await opens("checklist");
    await panel.filter({ hasText: "1 of 1 met" }).waitFor();
    assert.equal(await panel.locator(".checks b").innerText(), text);
    await opens("numbers");
    await panel.filter({ hasText: "Net margin" }).waitFor();
    const heads = await panel.locator("h3").evaluateAll((all) => all.filter((h) => /Net margin/.test(h.nextElementSibling!.textContent!)).map((h) => h.textContent));
    assert.deepEqual(heads, [under]);
    assert.equal(await panel.locator("h3:text-is('Value') + dl + p").innerText(), shares);
    if (process.env.PICTURES) await page.tab.screenshot({ path: `${process.env.PICTURES}/margin-${under.slice(0, 4)}.png` });
  }
  for (const path of ["values", "values/*", "company/*"]) await page.tab.unroute(`**/api/${path}`);
  await page.tab.evaluate(() => { for (const key of ["stock-columns", "stock-desk:screens", "checklist"]) localStorage.removeItem(key); });
});

test("an alert on a group, from when one could be set, says that it isn't checked", async () => {
  const alert = { symbol: groupSymbol("Computers and hardware"), kind: "price", above: true, target: 500, since: 1 };
  await page.tab.evaluate((all) => localStorage.setItem("stock-desk:alerts", all), JSON.stringify([alert, { ...alert, symbol: STOCKS[0]!.symbol, target: 1e6 }]));
  await page.tab.reload();
  await page.tab.locator('#strip [data-panel="alerts"]').click();
  const rows = page.tab.locator("#panel .alerts li");
  await rows.nth(1).waitFor();
  assert.deepEqual((await rows.allInnerTexts()).map((text) => /Not checked/.test(text)), [true, false]);
});

test("at home a test message is shown by the page itself, and where it isn't allowed the panel says so", async () => {
  await page.tab.evaluate(() => {
    const shown: string[] = [];
    // Neither a test's browser nor its worker has a place to show one.
    class Shown { static permission = "denied"; constructor(title: string) { shown.push(title); } }
    Object.assign(window, { Notification: Shown, shown });
    ServiceWorkerContainer.prototype.getRegistration = () => Promise.resolve(undefined);
  });
  const button = page.tab.getByRole("button", { name: "Send a test message" }), said = page.tab.locator("#panel [role=status]");
  await button.click();
  await said.filter({ hasText: "switched off for this page" }).waitFor();
  await page.tab.evaluate(() => { (Notification as unknown as { permission: string }).permission = "granted"; });
  await button.click();
  await said.filter({ hasText: "Do Not Disturb" }).waitFor();
  assert.deepEqual(await page.tab.evaluate(() => (window as unknown as { shown: string[] }).shown), ["Test message"]);
});

/** How much of the latest bars is seen: the pixels in their two colours beside the scale. */
async function ofBars(): Promise<number> {
  await page.tab.evaluate(() => new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done))));
  const { x, y, width, height } = (await page.tab.locator("#chart").boundingBox())!;
  const shot = await page.tab.screenshot({ clip: { x: x + width - 140, y, width: 75, height: height * 0.7 } });
  return page.tab.evaluate(async (data) => {
    const image = new Image();
    image.src = `data:image/png;base64,${data}`;
    await image.decode();
    const context = new OffscreenCanvas(image.width, image.height).getContext("2d")!;
    context.drawImage(image, 0, 0);
    const { data: all } = context.getImageData(0, 0, image.width, image.height), colours = ["0,112,94", "214,0,7"];
    let count = 0;
    for (let i = 0; i < all.length; i += 4) if (colours.includes(all.slice(i, i + 3).join())) count++;
    return count;
  }, shot.toString("base64"));
}

test("an alert at the price of now leaves the latest bars to be seen", async () => {
  const { symbol } = STOCKS[0]!, { bars } = (await (await fetch(`${desk.site}api/history/${symbol}`)).json()) as { bars: { close: number }[] };
  const target = bars.at(-1)!.close, seen: number[] = [];
  await page.open(`${desk.site}#${symbol}`);
  for (const alerts of [[], [{ symbol, kind: "price", above: true, target, since: 1, met: { at: Date.now(), price: target, level: target } }]]) {
    await page.tab.evaluate((all) => localStorage.setItem("stock-desk:alerts", all), JSON.stringify(alerts));
    await page.tab.reload();
    await page.tab.waitForSelector("#chartside:not(.waiting) #legend span", { state: "attached" });
    seen.push(await ofBars());
  }
  assert.ok(seen[0]! > 20, `the bars are where the test looks: ${seen[0]} pixels`);
  assert.equal(seen[1], seen[0]);
});

test("with a panel open the line over the chart has two rows, and neither the block nor the tools lie over it", async () => {
  await page.open(`${desk.site}#${STOCKS[5]!.symbol}`);
  await page.tab.waitForFunction(() => /Composite\s*\d/.test(document.querySelector("#ratings")?.textContent ?? "") && /200 avg/.test(document.querySelector("#legend")?.textContent ?? ""));
  if (await page.tab.locator("#panel").isHidden()) await page.tab.locator('#strip [data-panel="alerts"]').click();
  const { x, y, width, height } = (await page.tab.locator("#chart").boundingBox())!;
  await page.tab.mouse.move(x + width * 0.7, y + height * 0.6);
  await page.tab.locator("#legend").waitFor();
  await page.tab.waitForFunction(() => document.querySelector<HTMLElement>("#chartside")!.style.getPropertyValue("--tools"));
  const lies = () => page.tab.evaluate(() => {
    const over = ["#block", "#charttools"].map((id) => document.querySelector(id)!.getBoundingClientRect());
    const pieces = [...document.querySelectorAll("#legend > *")].flatMap((part) => [...part.getClientRects()]);
    return {
      rows: new Set(pieces.map((piece) => Math.round((piece.top + piece.bottom) / 2 / 8))).size,
      under: pieces.filter((piece) => over.some((box) => piece.left < box.right && piece.right > box.left && piece.top < box.bottom && piece.bottom > box.top)).length,
    };
  });
  assert.deepEqual(await lies(), { rows: 2, under: 0 });
  // Other computers have wider letters, and the block is as wide as they make it.
  await page.tab.evaluate(() => { document.querySelector<HTMLElement>("#figures")!.style.paddingRight = "50px"; });
  await page.tab.waitForTimeout(100);
  assert.equal((await lies()).under, 0);
  // Another stock compared has a line of its own there, which covers no more than its text.
  await page.tab.locator('#compare button').first().click();
  await page.tab.getByLabel("Compare with another stock or index").fill(STOCKS[1]!.symbol);
  await page.tab.keyboard.press("Enter");
  await page.tab.waitForFunction(() => document.querySelector("#legend > div"));
  await page.tab.keyboard.press("Escape");
  await page.tab.mouse.move(x + width * 0.7, y + height * 0.6);
  await page.tab.locator("#legend").waitFor();
  assert.equal((await lies()).under, 0);
  const [ground, words] = await page.tab.evaluate(() => {
    const line = document.querySelector("#legend > div")!, range = document.createRange();
    range.selectNodeContents(line);
    return [line.getBoundingClientRect().width, range.getBoundingClientRect().width];
  });
  assert.ok(ground! < words! + 2, `${ground} for ${words}`);
  if (process.env.PICTURES) await page.tab.locator("#chartside").screenshot({ path: `${process.env.PICTURES}/legend.png` });
});
