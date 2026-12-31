// The very first start of an app that takes the companies' figures from the published data: they arrive after the page is open.
import assert from "node:assert/strict";
import { after, before, test } from "node:test";
import { openBrowser, type Page } from "../../scripts/browser.ts";

process.env.SEC = "0";
const { openDesk, STOCKS } = await import("./desk.ts");
const { db } = await import("../../src/server/db.ts");
const { rank } = await import("../../src/server/refresh.ts");

let desk: Awaited<ReturnType<typeof openDesk>>, page: Page;
const [first, second] = STOCKS.map((s) => s.symbol) as [string, string];

before(async () => {
  desk = await openDesk();
  // The prices are there, and nothing of the companies.
  db.exec("DELETE FROM companies");
  await rank();
  page = await openBrowser(1440, 900);
  page.tab.setDefaultTimeout(12_000);
  // The prices are still being downloaded, so the page asks how far they are every few seconds.
  await page.tab.route("**/api/status", async (route) => {
    const status = await (await route.fetch()).json();
    await route.fulfill({ json: { ...status, looking: true } });
  });
});
after(async () => {
  await page.close();
  desk.close();
});

const period = (end: string, eps: number) => ({ start: "", end, eps, sales: 1e9 * eps, epsChange: 20, salesChange: 20, margin: 10, epsDerived: false, salesDerived: false, announced: null });

/** What the first published data brings, as the app stores it. */
function publish() {
  const store = db.prepare("INSERT INTO companies (symbol, outcome, data, checked_at) VALUES (?, 'ok', ?, 1)");
  for (const { symbol } of STOCKS) {
    const quarters = ["2025-12-31", "2026-03-31", "2026-06-30", "2026-09-30"].map((end, i) => period(end, 1 + i / 10));
    const annual = { netIncome: null, grossProfit: null, operatingIncome: null, equity: null, operatingCashFlow: null, longTermDebt: null };
    store.run(symbol, JSON.stringify({ symbol, sic: "3570", industry: "Computers", quarters, years: [period("2024-12-31", 3), period("2025-12-31", 4)], shares: 4e9, annual }));
  }
  db.exec(`INSERT INTO published (id, day, built, kinds) VALUES (1, '2026-12-22', '2026-12-22T22:00:00Z', '["companies"]')`);
}

const years = () => page.tab.locator("#years");
const panel = () => page.tab.locator("#panel");

test("the open stock's figures come by themselves once the published data is there, and so do those looked at before", async () => {
  await page.open(`${desk.site}#${second}`);
  await years().getByText("The companies' figures haven't been downloaded yet. The app tries again by itself.").waitFor();
  await page.tab.goto(`${desk.site}#${first}`);
  await page.tab.locator(`#tablewrap tr[data-symbol="${first}"][aria-selected="true"]`).waitFor();
  await page.tab.locator('#strip [data-panel="numbers"]').click();
  await panel().getByText("haven't been downloaded yet").waitFor();
  assert.equal(await years().locator("table").count(), 0);

  publish();
  await rank();
  await years().locator("tbody tr").first().waitFor();
  await panel().getByText("Market value").waitFor();
  assert.equal(await panel().getByText("haven't been downloaded yet").count(), 0);

  await page.tab.goto(`${desk.site}#${second}`);
  await page.tab.waitForFunction((symbol) => document.querySelector("#masthead")!.textContent!.includes(symbol), second);
  await years().locator("tbody tr").first().waitFor();
  assert.deepEqual(page.errors, []);
});
