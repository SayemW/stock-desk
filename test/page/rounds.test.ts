// An evening's first round, whose night says so in its name: `npm run test:page`.
import assert from "node:assert/strict";
import { after, before, test } from "node:test";
import { openBrowser, type Page } from "../../scripts/browser.ts";
import { closedAt } from "../../src/shared/calendar.ts";
import { openDesk, STOCKS } from "./desk.ts";
import { hosted } from "./hosted.ts";

let desk: Awaited<ReturnType<typeof openDesk>>, page: Page;
before(async () => {
  desk = await openDesk([], { files: true });
  const { bars } = (await (await fetch(`${desk.site}api/history/${STOCKS[0]!.symbol}`)).json()) as { bars: { time: string }[] }, day = bars.at(-1)!.time;
  page = await openBrowser(1440, 900);
  page.tab.setDefaultTimeout(20_000);
  await page.tab.clock.install({ time: closedAt(day) + 20 * 60_000 });
  await page.tab.route("**/api/live", (route) => route.fulfill({ json: { phase: "after", quotes: {}, today: null } }));
  await page.tab.addInitScript(() => { if (window === top) localStorage.setItem("own:7:stock-desk:screens", JSON.stringify([{ id: "heavy", folder: "", name: "Heavy trading", rules: [{ measure: "volumeVsAverage", min: -90 }] }])); });
  await hosted(page, desk.site, `${day}-f1-2117-first`);
  await page.open(`${desk.site}#${STOCKS[0]!.symbol}`);
});
after(async () => {
  await page?.close();
  desk?.close();
});

test("after the first round the line says that all is up to date, and the day's volume is there", async () => {
  await page.tab.clock.runFor(5000);
  await page.tab.waitForFunction(() => /date/.test(document.querySelector("#late")?.textContent ?? ""));
  assert.match(await page.tab.locator("#late").innerText(), /^Up to date/);
  const place = await page.tab.locator("#tablewrap thead th").evaluateAll((all) => all.findIndex((th) => /Vol/.test(th.textContent!)));
  assert.match(await page.tab.locator("#tablewrap tbody tr[data-symbol]").first().locator("> *").nth(place).innerText(), /\d/);
  await page.tab.getByRole("button", { name: "Screens", exact: true }).or(page.tab.getByRole("tab", { name: "Screens" })).first().click();
  await page.tab.getByText("Heavy trading").filter({ visible: true }).click();
  await page.tab.waitForFunction(() => /Heavy trading/.test(document.querySelector("#table-name")!.textContent!) && document.querySelector("#tablewrap tbody tr[data-symbol]"));
  assert.doesNotMatch((await page.tab.locator("#report-title").textContent())!, /Hardly any stock|not known|later/);
  if (process.env.PICTURES) await page.tab.screenshot({ path: `${process.env.PICTURES}/first.png` });
  assert.deepEqual(page.errors, []);
});
