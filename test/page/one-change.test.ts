// The change on the day of a split that isn't recognised, the same wherever the page has it: `npm run test:page`.
import assert from "node:assert/strict";
import { after, before, test } from "node:test";
import { closedAt, isSession } from "../../src/shared/calendar.ts";
import { openBrowser, type Page } from "../../scripts/browser.ts";
import { openDesk, STOCKS } from "./desk.ts";

const first = STOCKS[0]!.symbol;
const DAY = (() => {
  for (let at = Date.now(); ; at += 86_400_000) { const day = new Date(at).toISOString().slice(0, 10); if (isSession(day)) return day; }
})();
const NOW = closedAt(DAY) - 61 * 60_000;
let desk: Awaited<ReturnType<typeof openDesk>>, page: Page;
before(async () => {
  desk = await openDesk([], { files: true });
  const stored = ((await (await fetch(`${desk.site}api/history/${first}`)).json()) as { bars: { close: number }[] }).bars.at(-1)!.close;
  // One new share for 3.737367 old ones, and a fall of a fifth since.
  const previousClose = stored * 3.737367, price = previousClose * 0.8;
  page = await openBrowser(1440, 900);
  await page.tab.clock.install({ time: NOW });
  await page.tab.routeWebSocket(/yahoo/, () => {});
  await page.tab.route("**/api/live", (route) => route.fulfill({ json: {
    phase: "open", quotes: { [first]: { price, change: -20, at: NOW - 30_000, soFar: { high: price, low: price, volume: 1000 } } },
    today: { symbol: first, bar: { time: DAY, open: price, high: price, low: price, close: price, volume: 1000, partial: true }, previousClose, at: NOW - 30_000 },
  } }));
  await page.open(`${desk.site}#${first}`);
});
after(async () => {
  await page?.close();
  desk?.close();
});

test("the price's change, the line over the chart and the row all go by the close before that Yahoo names", async () => {
  for (const place of ["#last", "#legend", `#tablewrap tr[data-symbol="${first}"]`])
    await page.tab.waitForFunction((at) => document.querySelector<HTMLElement>(at)?.innerText.includes("-20.0%"), place, { timeout: 20_000 });
  assert.doesNotMatch(await page.tab.locator("#last").innerText(), /\+/);
});
