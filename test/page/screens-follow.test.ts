// An open screen or report when newer ratings come: it's worked out again by itself, and nothing else of it moves.
import assert from "node:assert/strict";
import { after, before, test } from "node:test";
import { openBrowser, type Page } from "../../scripts/browser.ts";
import { openDesk, STOCKS } from "./desk.ts";

const all = STOCKS.map((s) => s.symbol), GONE = all[1]!, NEW = all[0]!;
let desk: Awaited<ReturnType<typeof openDesk>>, page: Page, evening = false, fails = false;
before(async () => {
  desk = await openDesk();
  page = await openBrowser(1200, 640);
  page.tab.setDefaultTimeout(20_000);
  // Before the evening the screen lacks the first stock, after it the second.
  await page.tab.route("**/api/screen", async (route) => {
    if (fails) return route.fulfill({ status: 503, json: { error: "Not now" } });
    const response = await route.fetch(), answer = await response.json(), out = evening ? GONE : NEW;
    return route.fulfill({ response, json: { ...answer, rows: answer.rows.filter(({ symbol }: { symbol: string }) => symbol !== out) } });
  });
  await page.tab.addInitScript(() => {
    localStorage.setItem("stock-desk:screens", JSON.stringify([{ id: "mine", name: "Mine", folder: "F", rules: [{ measure: "price", min: 1 }] }]));
    localStorage.setItem("report", "mine");
  });
  await page.open(`${desk.site}#${all[5]}`);
  await row(GONE).waitFor();
});
after(async () => {
  await page?.close();
  desk?.close();
});
const row = (symbol: string) => page.tab.locator(`#tablewrap tr[data-symbol="${symbol}"]`);
const shown = () => page.tab.locator("#tablewrap tbody tr[data-symbol]").evaluateAll((rows) => rows.map((one) => (one as HTMLElement).dataset.symbol!));
const night = () => page.tab.evaluate(() => { document.dispatchEvent(new Event("new-night")); });

test("what matches only now comes and what doesn't any more goes, while the order, the picked rows and the open stock stay", async () => {
  await page.tab.locator("#tablewrap thead th", { hasText: "Symbol" }).click();
  await row(all[2]!).locator(".pick").click();
  await row(GONE).locator(".pick").click();
  const before = await shown();
  assert.deepEqual(before, all.filter((s) => s !== NEW).sort());
  // Whatever stands there for a moment only is noted, too.
  await page.tab.evaluate(() => {
    const seen: string[] = (window as unknown as { seen: string[] }).seen = [];
    const note = () => { seen.push(document.querySelector("#tablewrap tbody tr[data-symbol]") ? document.querySelector("#report-title")!.textContent! : "empty"); };
    for (const place of ["#tablewrap", "#report-title"]) new MutationObserver(note).observe(document.querySelector(place)!, { childList: true, subtree: true, characterData: true });
  });
  evening = true;
  await night();
  await row(NEW).waitFor();
  assert.deepEqual(await shown(), all.filter((s) => s !== GONE).sort());
  assert.deepEqual(await page.tab.locator("#tablewrap tr:has(.pick:checked)").evaluateAll((rows) => rows.map((one) => (one as HTMLElement).dataset.symbol)), [all[2]]);
  assert.equal(await page.tab.locator('#tablewrap tr[aria-selected="true"]').getAttribute("data-symbol"), all[5]);
  assert.deepEqual((await page.tab.evaluate(() => (window as unknown as { seen: string[] }).seen)).filter((text) => /empty|Loading/.test(text)), []);
});

test("the row at the top stays there when one comes above it", async () => {
  await page.tab.locator("#tablewrap").evaluate((wrap) => { wrap.style.alignSelf = "flex-start"; wrap.style.height = wrap.style.maxHeight = "120px"; });
  await page.tab.waitForTimeout(100);
  await page.tab.locator("#tablewrap").evaluate((wrap) => { wrap.scrollTop = 100; });
  const place = () => page.tab.evaluate(() => {
    const wrap = document.querySelector("#tablewrap")!, line = wrap.querySelector("thead th")!.getBoundingClientRect().bottom;
    const top = [...wrap.querySelectorAll<HTMLElement>("tbody tr[data-symbol]")].find((one) => one.getBoundingClientRect().bottom > line + 1)!;
    return [top.dataset.symbol, Math.round(top.getBoundingClientRect().top - line)];
  });
  const before = await place();
  assert.notEqual(before[0], (await shown())[0], "it is scrolled");
  const count = (await page.tab.locator("#row-count").textContent())!;
  evening = false;
  await night();
  await page.tab.waitForTimeout(1500);
  assert.deepEqual(await place(), before, count);
});

test("where it can't be worked out again, what is there stays", async () => {
  const before = await shown(), title = await page.tab.locator("#report-title").textContent();
  fails = true;
  await night();
  await page.tab.waitForTimeout(1000);
  assert.deepEqual([await shown(), await page.tab.locator("#report-title").textContent()], [before, title]);
});
