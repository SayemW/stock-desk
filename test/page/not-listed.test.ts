// A symbol on a person's list that no list of stocks has any more, as after a change of name: `npm run test:page`. PICTURES names a folder for what it looks like.
import assert from "node:assert/strict";
import { after, before, test } from "node:test";
import { openBrowser, type Page } from "../../scripts/browser.ts";
import { openDesk, STOCKS } from "./desk.ts";

const { db } = await import("../../src/server/db.ts"), { readLists, setMember } = await import("../../src/server/watchlists.ts");
const { symbol } = STOCKS[0]!;
let desk: Awaited<ReturnType<typeof openDesk>>, page: Page;
before(async () => {
  desk = await openDesk([], { files: true });
  setMember(db, 0, readLists(db, 0)[0]!.id, "GONE", true);
  page = await openBrowser(1440, 900);
  page.tab.setDefaultTimeout(20_000);
  await page.tab.route("**/api/live", (route) => route.fulfill({ json: { phase: "closed", quotes: {}, today: null } }));
});
after(async () => {
  await page?.close();
  desk?.close();
});

test("its row, its alert and its page say so, and no other stock's chart stands beside that", async () => {
  await page.open(`${desk.site}#${symbol}`);
  await page.tab.evaluate((there) => localStorage.setItem("stock-desk:alerts", JSON.stringify(["GONE", there].map((one) => ({ symbol: one, kind: "price", above: true, target: 9999, since: 1 })))), symbol);
  await page.tab.reload();
  const side = page.tab.locator("#chartside"), alerts = page.tab.locator("#panel .alerts li"), row = page.tab.locator('#tablewrap tr[data-symbol="GONE"]');
  await page.tab.locator('#strip [data-panel="alerts"]').click();
  await alerts.filter({ hasText: "GONE" }).filter({ hasText: "Not in the list of stocks: if its symbol has changed, this alert can't come" }).waitFor();
  assert.doesNotMatch(await alerts.filter({ hasText: symbol }).innerText(), /list of stocks/);
  await page.tab.locator("#tablewrap").evaluate((wrap) => wrap.scrollTo(0, 9999));
  await row.filter({ hasText: "Not in the list of stocks" }).click();
  await page.tab.locator("#status").filter({ hasText: "GONE isn't in the list of stocks: it may be new, or have another symbol now" }).waitFor();
  assert.equal(await side.isVisible(), false);
  if (process.env.PICTURES) await page.tab.screenshot({ path: `${process.env.PICTURES}/not-listed.png` });
  await page.tab.locator("#tablewrap").evaluate((wrap) => wrap.scrollTo(0, 0));
  await page.tab.locator(`#tablewrap tr[data-symbol="${symbol}"]`).click();
  await page.tab.waitForFunction(() => !document.querySelector("#chartside")!.classList.contains("waiting"));
  assert.equal(await side.isVisible(), true);
  assert.deepEqual(page.errors, []);
});
