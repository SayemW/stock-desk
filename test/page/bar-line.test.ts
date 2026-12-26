// The line about the bar under the pointer, over the chart at every width: `npm run test:page`. PICTURES names a folder for what it looks like.
import assert from "node:assert/strict";
import { after, before, test } from "node:test";
import { openBrowser, type Page } from "../../scripts/browser.ts";
import { openDesk, STOCKS } from "./desk.ts";

const FIRST = STOCKS[0]!.symbol, NOW = Date.parse("2026-12-23T18:00:00-05:00") / 1000;
let desk: Awaited<ReturnType<typeof openDesk>>, page: Page;
before(async () => {
  desk = await openDesk();
  page = await openBrowser(1440, 900);
  page.tab.setDefaultTimeout(20_000);
  const bars = Array.from({ length: 78 }, (_, i) => ({ at: NOW - 30_600 + i * 300, open: 100, high: 101, low: 99, close: 100.5, volume: 10_000 }));
  await page.tab.route("**/api/intraday/**", (route) => route.fulfill({ json: { symbol: FIRST, every: 5, previousClose: 99, bars, fetchedAt: new Date(NOW * 1000).toISOString() } }));
  await page.open(`${desk.site}#${FIRST}`);
  await page.tab.waitForFunction(() => /Composite\s*\d/.test(document.querySelector("#ratings")?.textContent ?? ""));
  // The widths of the block and the tools are measured by what is loaded some seconds later.
  await page.tab.waitForFunction(() => document.querySelector<HTMLElement>("#chartside")!.style.getPropertyValue("--high"));
});
after(async () => {
  await page?.close();
  desk?.close();
});

const boxes = () => page.tab.evaluate(() => {
  const of = (at: string) => document.querySelector(at)!.getBoundingClientRect(), [line, block, side] = [of("#legend"), of("#block"), of("#chartside")];
  return { height: line.height, width: line.width, isClear: line.left >= block.right || line.top >= block.bottom, toEdge: side.right - line.right };
});

test("on a phone every number of the block is to be seen", async () => {
  for (const width of [640, 390, 320]) {
    await page.tab.setViewportSize({ width, height: 900 });
    await page.tab.waitForTimeout(150);
    const cut = await page.tab.evaluate(() => [...document.querySelectorAll("#years :is(th, td), #ratings :is(dt, dd)")].filter((one) => {
      const { left, right, bottom } = one.getBoundingClientRect(), side = document.querySelector("#figures")!.getBoundingClientRect();
      return right > Math.min(side.right, innerWidth) + 1 || left < side.left || bottom > side.bottom + 1;
    }).map((one) => one.textContent));
    if (process.env.PICTURES) await page.tab.screenshot({ path: `${process.env.PICTURES}/block-${width}.png` });
    assert.deepEqual(cut, [], `${width}`);
  }
});

test("the line has room beside the block or under it, and stays off the price axis", async () => {
  for (const kind of ["Days", "Minutes"]) {
    for (const width of [1440, 1100, 820, 390, 320]) {
      await page.tab.setViewportSize({ width, height: 900 });
      if (kind === "Minutes" && width === 1440) {
        await page.tab.getByRole("button", { name: /Minutes/ }).first().click();
        await page.tab.getByText(/^5( min.*)?$/).filter({ visible: true }).first().click();
        await page.tab.locator(".intraday canvas").first().waitFor();
      }
      const chart = (await page.tab.locator(kind === "Days" ? "#chart" : ".intraday").first().boundingBox())!;
      await page.tab.mouse.move(chart.x + chart.width / 2, chart.y + chart.height * 0.6);
      await page.tab.waitForFunction(() => /Vol/.test(document.querySelector<HTMLElement>("#legend")!.innerText));
      const { height, width: wide, isClear, toEdge } = await boxes();
      if (process.env.PICTURES) await page.tab.screenshot({ path: `${process.env.PICTURES}/line-${kind}-${width}.png` });
      assert.ok(isClear, `${kind} at ${width}: over the block`);
      assert.ok(toEdge >= 60, `${kind} at ${width}: ${toEdge} px from the edge, where the prices stand`);
      assert.ok(height <= 90 && wide >= 150, `${kind} at ${width}: ${wide} by ${height}`);
    }
  }
  assert.deepEqual(page.errors, []);
});
