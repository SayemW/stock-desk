// An exchange-traded fund on the page, as it is online: `npm run test:page`. PICTURES names a folder for what it looks like.
import assert from "node:assert/strict";
import { after, before, test } from "node:test";
import { openBrowser, type Page } from "../../scripts/browser.ts";
import { FUND, openDesk, STOCKS } from "./desk.ts";
import { hosted } from "./hosted.ts";

const first = STOCKS[0]!.symbol, { symbol, name } = FUND;
let desk: Awaited<ReturnType<typeof openDesk>>, page: Page;
const asked: string[] = [];
before(async () => {
  desk = await openDesk([], { files: true });
  page = await openBrowser(1440, 900);
  page.tab.setDefaultTimeout(20_000);
  await hosted(page, desk.site);
  page.tab.on("request", (request) => { asked.push(new URL(request.url()).pathname + new URL(request.url()).search); });
  await page.open(`${desk.site}#${first}`);
  await page.tab.waitForFunction(() => /Composite\s*\d/.test(document.querySelector("#ratings")?.textContent ?? ""));
});
after(async () => {
  await page?.close();
  desk?.close();
});

const text = (of: string) => page.tab.locator(of).first().innerText().then((said) => said.replace(/\s+/g, " ").trim());
const named = (of: string) => page.tab.waitForFunction((s) => document.querySelector("#title")?.textContent?.startsWith(`${s} `) && !document.querySelector("#title")!.textContent.endsWith("…"), of);
/** The price is as wide as it is, and moves the figures beside it, as between any two stocks. */
const places = () => page.tab.evaluate(() => ["#chart", "#legend", "#facts", "#last", "#masthead"].map((of) => { const { x, y, width, height } = document.querySelector(of)!.getBoundingClientRect(); return of === "#facts" || of === "#last" ? [of, y, height].join(" ") : [of, x, y, height, width].join(" "); }));
const picture = async (called: string) => { if (process.env.PICTURES) await page.tab.screenshot({ path: `${process.env.PICTURES}/${called}.png` }); };

test("it's found by its name, marked, and opens with its price and nothing of a company", async () => {
  await page.tab.keyboard.type("spdr");
  await page.tab.waitForSelector("#search li");
  assert.equal(await text("#search li"), `${symbol} ${name} ETF`);
  await picture("search");
  assert.ok(!asked.some((path) => path.startsWith("/api/history")), "no prices for one that isn't opened");
  await page.tab.keyboard.press("Enter");
  await named(symbol);
  await page.tab.waitForFunction(() => document.querySelector("#years")?.textContent === "ETF");
  assert.equal(await text("#ratings"), "");
  assert.ok(!/Market value/.test(await text("#facts")) && /Average volume/.test(await text("#facts")));
  assert.match(await text("#last"), /\d+\.\d\d/);
  assert.equal(asked.filter((path) => path.startsWith("/api/history")).join(), `/api/history/${symbol}?recent=1`);
  await picture("opened");
});

test("its panels say in one line what there isn't", async () => {
  for (const [id, line] of [["numbers", "An ETF has no company figures."], ["owners", "An ETF has no owners here."], ["industry", "An ETF is in no industry group."], ["checklist", "An ETF has no ratings to check."]] as const) {
    await page.tab.locator(`[data-panel="${id}"]`).click();
    await page.tab.waitForFunction((l) => document.querySelector("#panel")?.textContent?.includes(l), line);
    await picture(id);
  }
  await page.tab.locator('[data-panel="technical"]').click();
  await page.tab.waitForFunction(() => /This year/.test(document.querySelector("#panel")?.textContent ?? "") && /range/i.test(document.querySelector("#panel")!.textContent));
  assert.doesNotMatch(await text("#panel"), /RS|—/);
  await picture("technical");
  await page.tab.locator('[data-panel="technical"]').click();
});

test("on a list it has a row by its price", async () => {
  await page.tab.evaluate(() => { document.querySelector<HTMLElement>("#keep")!.click(); });
  const row = page.tab.locator(`#tablewrap tr[data-symbol="${symbol}"]`);
  await page.tab.waitForFunction((s) => /ETF Trust.*\d\.\d\d/.test(document.querySelector(`#tablewrap tr[data-symbol="${s}"]`)?.textContent ?? ""), symbol);
  await row.scrollIntoViewIfNeeded();
  assert.match(await row.innerText(), /%/);
  await picture("list");
});

/** But for the block over the chart, which is one line for a fund. */
test("nothing moves between a stock and a fund, and stepping past one asks for no more", async () => {
  for (const width of [1440, 1100, 390]) {
    await page.tab.setViewportSize({ width, height: 900 });
    const seen: string[][] = [];
    for (const one of [first, symbol]) {
      await page.tab.evaluate((s) => { location.hash = s; }, one);
      await named(one);
      await page.tab.waitForFunction((isFund) => (document.querySelector("#years")?.textContent === "ETF") === isFund, one === symbol);
      await page.tab.waitForTimeout(300);
      seen.push(await places());
      await picture(`${one}-${width}`);
    }
    assert.deepEqual(seen[1], seen[0], `${width}`);
  }
  assert.equal(asked.filter((path) => path.startsWith("/n/") && path.includes(symbol) && path.includes("/stocks/")).length, 0);
  assert.deepEqual(page.errors, []);
});

test("on a past day it ends there", async () => {
  await page.tab.setViewportSize({ width: 1440, height: 900 });
  const day = await page.tab.evaluate(() => { const at = new Date(Date.now() - 60 * 86_400_000); while (at.getUTCDay() !== 3) at.setUTCDate(at.getUTCDate() - 1); return at.toISOString().slice(0, 10); });
  await page.tab.goto(`${desk.site}#${symbol}@${day}`);
  await page.tab.reload();
  await named(symbol);
  await page.tab.waitForFunction((d) => document.querySelector("#today")?.textContent === d, new Date(day).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" }));
  await picture("past");
});
