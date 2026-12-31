// The menu of the chart's lines: one put on, set, taken off and found again, and what an older page may do to the list: `npm run test:page`. PICTURES names a folder for what it looks like.
import assert from "node:assert/strict";
import { after, before, test } from "node:test";
import { openBrowser, type Page } from "../../scripts/browser.ts";
import { openDesk, STOCKS } from "./desk.ts";

const [first, second] = STOCKS.map((s) => s.symbol) as [string, string];
let desk: Awaited<ReturnType<typeof openDesk>>, page: Page;
async function opened(symbol: string) {
  await page.tab.waitForFunction((s) => document.querySelector("#title")?.textContent?.startsWith(`${s} `) && document.querySelector("#chartside:not(.waiting) #legend span") && document.querySelector("#years tbody td"), symbol);
}
before(async () => {
  desk = await openDesk([], { files: true });
  page = await openBrowser(1440, 1000);
  page.tab.setDefaultTimeout(8_000);
  // An hour of the last day's five minutes.
  await page.tab.route("**/api/intraday/**", async (route) => {
    const { bars } = (await (await fetch(`${desk.site}api/history/${first}`)).json()) as { bars: { time: string }[] };
    const opens = Date.parse(`${bars.at(-1)!.time}T19:55:00Z`) / 1000 - 3600;
    await route.fulfill({ json: { symbol: first, every: 5, previousClose: 20, bars: Array.from({ length: 13 }, (_, i) => ({ at: opens + i * 300, open: 20, high: 21, low: 19, close: 20 + i / 100, volume: 1000 })), fetchedAt: new Date().toISOString() } });
  });
  await page.open(`${desk.site}#${first}`);
  await opened(first);
});
after(async () => {
  await page?.close();
  desk?.close();
});

const list = () => page.tab.getByRole("dialog", { name: "Indicators", exact: true });
const rows = async () => (await list().locator(".row > span").allInnerTexts()).map((text) => text.trim());
const legend = async () => (await page.tab.locator("#legend").innerText()).replace(/\s+/g, " ");
const says = (part: string, isThere = true) => page.tab.waitForFunction(([text, wanted]) => document.querySelector("#legend")!.textContent!.replace(/\s+/g, " ").includes(text as string) === wanted, [part, isThere] as const);
const button = (name: string | RegExp) => list().getByRole("button", { name, exact: typeof name === "string" });
async function openMenu() {
  await page.tab.locator("#indicators > button").first().click();
  await list().locator(".adds button").first().waitFor();
}
const picture = async (name: string) => { if (process.env.PICTURES) await page.tab.screenshot({ path: `${process.env.PICTURES}/${name}.png` }); };
const field = (name: string) => list().getByLabel(name, { exact: true });

test("the two averages stand in the list, and one that is set changes the chart at once", async () => {
  await openMenu();
  assert.deepEqual(await rows(), ["50-day average", "200-day average"]);
  await picture("line-menu");
  await button("Settings: 50-day average").click();
  await field("Length").fill("60");
  await says("60 avg");
  await field("Type").selectOption("Exponential average");
  await says("EMA 60");
  await field("Line").selectOption("Thick");
  await field("Colour").fill("#00aa00");
  await picture("line-settings");
  await button("Usual settings").click();
  await says("50 avg");
  assert.equal(await field("Colour").inputValue(), "#1d87cd");
  await button("Done").click();
  assert.equal(await page.tab.evaluate(() => document.activeElement?.getAttribute("aria-label")), "Settings: 50-day average");
});

test("on a page just opened an average of another price is drawn, and the chart stays", async () => {
  for (const [name, choice, label] of [["Price", "High", "SMA 50, high"], ["Length counts", "Bars", "SMA 50"]] as const) {
    await page.tab.evaluate(() => localStorage.removeItem("chart-lines"));
    await page.tab.reload();
    await opened(first);
    await openMenu();
    await button("Settings: 50-day average").click();
    await field(name).selectOption(choice);
    await says(`${label} `);
    assert.ok(await page.tab.locator("#chart canvas").first().isVisible());
  }
  await button("Usual settings").click();
  await button("Done").click();
  assert.deepEqual(page.errors, []);
});

test("a line is found by its short name, put on with its usual settings, and taken off", async () => {
  await list().getByRole("searchbox").fill("adr");
  assert.deepEqual(await list().locator(".adds button").allInnerTexts().then((all) => all.map((text) => text.replace(/\s+/g, " "))), ["Average daily range ADR"]);
  await page.tab.keyboard.press("Tab");
  await page.tab.keyboard.press("Enter");
  await field("Shown in").waitFor();
  await says("ADR 21 ");
  await field("Shown in").selectOption("Dollars");
  await says("ADR 21, dollars");
  await picture("line-adr");
  await button("Remove").click();
  await says("ADR", false);
  assert.deepEqual(await rows(), ["50-day average", "200-day average"]);
});

test("an average that's taken off stays off, on every timeframe and after a reload, and comes back from the list", async () => {
  await button("Remove 200-day average").click();
  await says("200 avg", false);
  await page.tab.keyboard.press("Escape");
  await page.tab.locator('#timeframes [data-t="W"]').click();
  await says("10 avg");
  await says("40 avg", false);
  await page.tab.locator('#timeframes [data-t="D"]').click();
  await page.tab.reload();
  await opened(first);
  await says("50 avg");
  assert.ok(!(await legend()).includes("200 avg"));
  await openMenu();
  await button("200-day average").click();
  await button("Done").click();
  assert.deepEqual(await rows(), ["50-day average", "200-day average"]);
  await page.tab.keyboard.press("Escape");
  await says("200 avg");
});

test("a double click on a line opens its settings", async () => {
  const box = (await page.tab.locator("#chart").boundingBox())!;
  const found = await page.tab.evaluate(({ y, width, height }) => {
    // Where the line is, by its colour.
    for (const canvas of document.querySelectorAll<HTMLCanvasElement>("#chart canvas")) {
      const at = canvas.getBoundingClientRect(), scale = canvas.width / at.width;
      if (at.width < width / 2 || !canvas.height || at.top > y + height / 2) continue;
      const { data } = canvas.getContext("2d")!.getImageData(0, 0, canvas.width, canvas.height);
      for (let across = Math.round(at.width * 0.7); across > at.width * 0.3; across--) for (let down = 60; down < at.height - 10; down++) {
        const i = 4 * (Math.round(down * scale) * canvas.width + Math.round(across * scale));
        if (Math.hypot(data[i]! - 0x4c, data[i + 1]! - 0x16, data[i + 2]! - 0x98) < 40) return { x: at.left + across, y: at.top + down };
      }
    }
    return null;
  }, box);
  assert.ok(found);
  await page.tab.mouse.dblclick(found.x, found.y);
  await field("Length").waitFor();
  assert.equal(await list().locator("b").first().innerText(), "200-day average");
  await page.tab.keyboard.press("Escape");
});

test("a strip that was dragged keeps its height from stock to stock and after a reload", async () => {
  await openMenu();
  await button(/^RSI/).click();
  await page.tab.keyboard.press("Escape");
  await says("RSI 14");
  const heights = () => page.tab.evaluate(() => [...document.querySelectorAll<HTMLElement>("#chart tr")].map((row) => Math.round(row.getBoundingClientRect().height)).filter((height) => height > 5));
  await page.tab.waitForTimeout(300);
  const before = await heights(), at = await page.tab.evaluate(() => { const row = [...document.querySelectorAll("#chart tr")].filter((one) => one.getBoundingClientRect().height > 5)[2]!.getBoundingClientRect(); return { x: row.left + 300, y: row.top }; });
  await page.tab.mouse.move(at.x, at.y);
  await page.tab.mouse.down();
  await page.tab.mouse.move(at.x, at.y - 60, { steps: 5 });
  await page.tab.mouse.up();
  await page.tab.waitForTimeout(300);
  const dragged = await heights();
  assert.ok(dragged[2]! > before[2]! + 40, `${before} became ${dragged}`);
  await page.tab.evaluate((s) => { location.hash = `#${s}`; }, second);
  await opened(second);
  await page.tab.waitForTimeout(300);
  assert.deepEqual(await heights(), dragged);
  await page.tab.reload();
  await opened(second);
  await says("RSI 14");
  await page.tab.waitForTimeout(300);
  assert.deepEqual(await heights(), dragged);
});

test("the average daily range says on every timeframe what the top of the page does", async () => {
  await openMenu();
  await button(/^Average daily range/).click();
  await page.tab.keyboard.press("Escape");
  await says("ADR 21 ");
  const top = /Average daily range, 21 days\s*([\d.]+%)/.exec(await page.tab.locator("body").innerText())?.[1];
  assert.ok(top);
  for (const [timeframe, average] of [["W", "10 avg"], ["M", "10 avg"], ["D", "50 avg"]] as const) {
    await page.tab.locator(`#timeframes [data-t="${timeframe}"]`).click();
    await says(average);
    await says(`ADR 21 ${top}`);
  }
  await page.tab.evaluate((s) => { location.hash = `#${s}`; }, first);
  await opened(first);
  const daily = /Average daily range, 21 days\s*([\d.]+%)/.exec(await page.tab.locator("body").innerText())![1]!;
  await page.tab.locator("#minutes-button").click();
  await page.tab.locator('#timeframes [data-t="5"]').click();
  await page.tab.waitForSelector("#chartside.within");
  await says(`ADR 21 ${daily}`);
  await page.tab.locator('#timeframes [data-t="D"]').click();
});

test("what an older page keeps of the lines leaves this list whole", async () => {
  const kept = () => page.tab.evaluate(() => localStorage.getItem("chart-lines"));
  const whole = await kept();
  await page.tab.evaluate(() => {
    localStorage.setItem("indicators", "[]");
    window.dispatchEvent(new StorageEvent("storage", { key: "indicators", newValue: "[]" }));
  });
  await page.tab.waitForTimeout(200);
  assert.equal(await kept(), whole);
  await says("RSI 14");
  assert.deepEqual(page.errors, []);
});

test("a further indicator is found by its name, tells its lines apart, and is there after a reload", async () => {
  await page.tab.evaluate(() => localStorage.removeItem("chart-lines"));
  await page.tab.reload();
  await opened(first);
  await openMenu();
  for (const [query, name, label, told] of [["stochastic", /^Stochastic Stoch/, "Stoch 14/3/3 ", "Solid: %K. Dashed: %D."], ["adx", /^Average directional index/, "ADX 14 ", "Solid: ADX. Dashed: +DI. Dotted: −DI."], ["obv", /^On-balance volume/, "OBV ", ""], ["psar", /^Parabolic SAR/, "SAR 0.02/0.2 ", ""]] as const) {
    await list().getByRole("searchbox").fill(query);
    await button(name).click();
    await says(label);
    await list().getByText(told || "Colour").first().waitFor();
    await picture(`line-${query}`);
    await button("Done").click();
  }
  assert.ok(await button(/^RSI/).isDisabled());
  await page.tab.reload();
  await opened(first);
  for (const label of ["Stoch 14/3/3 ", "ADX 14 ", "OBV ", "SAR 0.02/0.2 "]) await says(label);
  await picture("lines-further");
});

test("VWAP is drawn within the day only, and its settings say so", async () => {
  await openMenu();
  await list().getByRole("searchbox").fill("vwap");
  await button(/^VWAP/).click();
  await list().getByText("Only drawn within the day.").waitFor();
  await says("VWAP", false);
  await page.tab.keyboard.press("Escape");
  await page.tab.locator("#minutes-button").click();
  await page.tab.locator('#timeframes [data-t="5"]').click();
  await page.tab.waitForSelector("#chartside.within");
  await says("VWAP 20.0");
  await page.tab.locator('#timeframes [data-t="D"]').click();
  await says("VWAP", false);
  assert.deepEqual(page.errors, []);
});
