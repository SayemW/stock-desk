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
/** What the server says of the day. */
let change = -20, at = NOW - 30_000;
let desk: Awaited<ReturnType<typeof openDesk>>, page: Page;
before(async () => {
  desk = await openDesk([], { files: true });
  const stored = ((await (await fetch(`${desk.site}api/history/${first}`)).json()) as { bars: { close: number }[] }).bars.at(-1)!.close;
  // One new share for 1.737367 old ones, and a fall of a fifth since.
  const previousClose = stored * 1.737367;
  page = await openBrowser(1440, 900);
  await page.tab.clock.install({ time: NOW });
  await page.tab.routeWebSocket(/yahoo/, () => {});
  await page.tab.route("**/api/live", (route) => {
    const price = previousClose * (1 + change / 100), day = { high: price, low: price, volume: 1000 };
    return route.fulfill({ json: {
      phase: "open", quotes: { [first]: { price, change, at, soFar: day } },
      today: { symbol: first, bar: { time: DAY, open: price, close: price, ...day, partial: true }, previousClose, at },
    } });
  });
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

test("the Technical panel's changes follow the price while it's open", async () => {
  await page.tab.locator('#strip [data-panel="technical"]').click();
  const says = (text: string) => page.tab.waitForFunction((wanted) => document.querySelector<HTMLElement>("#panel")?.innerText.replace(/\s+/g, " ").includes(wanted), text, { timeout: 20_000 });
  await says("Day -20.0%");
  const title = await page.tab.locator("#panel h2").elementHandle();
  change = -10;
  at = NOW + 30_000;
  await page.tab.clock.runFor(40_000);
  await says("Day -10.0%");
  assert.ok(await title!.evaluate((node) => node.isConnected), "the panel isn't drawn anew");
});
