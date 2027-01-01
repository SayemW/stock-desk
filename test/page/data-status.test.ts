// The quiet line in the top bar about how the data stands, and its card, on a day whose hours are known: `npm run test:page`. PICTURES names a folder for what it looks like.
import assert from "node:assert/strict";
import { after, before, test } from "node:test";
import { openBrowser, type Page } from "../../scripts/browser.ts";
import { groupSymbol } from "../../src/shared/industry.ts";
import type { LiveAnswer } from "../../src/shared/live.ts";
import type { DataTimes } from "../../src/shared/types.ts";
import type { RatingReport } from "../../src/shared/strength.ts";
import { openDesk, STOCKS } from "./desk.ts";

let desk: Awaited<ReturnType<typeof openDesk>>, page: Page;
const TUE = "2026-12-22", WED = "2026-12-23", FIRST = STOCKS[0]!.symbol;
const at = (time: string, day = WED) => Date.parse(`${day}T${time}:00-05:00`);
/** What the server knows, and the page's own clock. */
let now = at("11:00"), day = TUE, figures: string | null = null, trades = true, times: DataTimes = { ratings: 86, figures: 93 }, lacking = 0, late: string | undefined;

before(async () => {
  desk = await openDesk();
  page = await openBrowser(1440, 900);
  page.tab.setDefaultTimeout(20_000);
  const tools = await page.tab.context().newCDPSession(page.tab);
  await tools.send("Emulation.setTimezoneOverride", { timezoneId: "America/Los_Angeles" });
  await page.tab.route("**/api/ratings", async (route) => route.fulfill({ json: { ...(await (await route.fetch()).json()) as RatingReport, date: day } }));
  // The page asks for the ratings again where this answer is another.
  await page.tab.route("**/api/status", async (route) => route.fulfill({ json: { ...await (await route.fetch()).json(), day, lacking } }));
  await page.tab.route("**/api/market", async (route) => route.fulfill({ json: { ...await (await route.fetch()).json(), times, figuresDay: figures ?? day } }));
  await page.tab.route("**/api/live", async (route) => {
    const answer = await (await route.fetch()).json() as LiveAnswer;
    await route.fulfill({ json: { ...answer, late, phase: trades ? "open" : "closed", quotes: trades ? { [FIRST]: { price: 100, change: 1, at: now - 5000 } } : {} } });
  });
});
after(async () => {
  await page?.close();
  desk?.close();
});

const line = () => page.tab.locator("#late");
const opened = (selector: string) => page.tab.locator(selector);
async function opens(next: { lacking?: number; now: number; day: string; trades?: boolean; late?: string; times?: DataTimes }, width = 1440) {
  now = next.now;
  day = next.day;
  lacking = next.lacking ?? 0;
  trades = next.trades ?? false;
  late = next.late;
  times = next.times ?? { ratings: 86, figures: 93 };
  await page.tab.setViewportSize({ width, height: 900 });
  await page.tab.clock.setFixedTime(now);
  await page.open(`${desk.site}?${now}-${width}#${FIRST}`);
}
const says = (text: string) => page.tab.waitForFunction((wanted) => document.querySelector<HTMLElement>("#late")!.innerText.trim() === wanted, text);
const picture = async (name: string, height = 96) => { if (process.env.PICTURES) await page.tab.screenshot({ path: `${process.env.PICTURES}/${name}.png`, clip: { x: 0, y: 0, width: page.tab.viewportSize()!.width, height } }); };

const ROWS = [
  ["live", { now: at("11:00"), day: TUE, trades: true }, "Live · ratings from Tue", "Live"],
  ["waiting", { now: at("16:20"), day: TUE }, "New ratings around 5:30 PM ET", "Ratings 5:30 PM ET"],
  ["soon", { now: at("17:20"), day: TUE }, "New ratings in about 10 min", "Ratings in 10 min"],
  ["slow", { now: at("19:00"), day: TUE }, "Taking longer than usual", "Taking longer"],
  ["fresh", { now: at("18:00"), day: WED }, "Up to date", "Up to date"],
  ["late", { now: at("08:00", "2026-12-24"), day: TUE }, "Ratings from Tue, Wed's are late", "Ratings from Tue"],
  ["lacking", { now: at("18:30"), day: WED, lacking: 12 }, "Prices of 12 stocks still to come", "12 stocks to come"],
  ["refused", { now: at("11:00"), day: TUE, trades: true, late: "429" }, "Waiting for new prices", "Waiting for prices"],
] as const;

for (const [name, state, long, short] of ROWS) {
  test(`${name}: the line, and shorter on a narrow window, where nothing is pushed out`, async () => {
    await opens(state);
    await says(long);
    await picture(`status-${name}`);
    await page.tab.setViewportSize({ width: 1100, height: 900 });
    await says(short);
    await picture(`status-${name}-narrow`);
    for (const width of [1100, 820, 400]) {
      await page.tab.setViewportSize({ width, height: 900 });
      const places = () => page.tab.evaluate(() => ["#search", "#today"].map((id) => { const { left, width: wide } = document.querySelector(id)!.getBoundingClientRect(); return [left, wide].map(Math.round); }));
      const withLine = await places();
      await page.tab.evaluate(() => { document.querySelector<HTMLElement>("#late")!.style.display = "none"; });
      const without = await places();
      await page.tab.evaluate(() => { document.querySelector<HTMLElement>("#late")!.style.display = ""; });
      assert.deepEqual(withLine, without, `${width}`);
    }
    assert.deepEqual(page.errors, []);
  });
}

test("a click opens the card, and Escape closes it", async () => {
  await opens(ROWS[0][1]);
  await says(ROWS[0][2]);
  await line().click();
  const card = opened("#data-card");
  await card.locator("dd", { hasText: "around 5:40 PM ET" }).waitFor();
  assert.deepEqual(await card.locator("dd").allTextContents(), ["Live", "Tue, 22 Dec · next around 5:30 PM ET", "Tue, 22 Dec · next around 5:40 PM ET", "Thu, 24 Dec · closes early, 1:00 PM ET"]);
  await picture("status-card", 260);
  await page.tab.keyboard.press("Escape");
  await card.waitFor({ state: "hidden" });
  await page.tab.setViewportSize({ width: 400, height: 900 });
  await line().click();
  await card.waitFor();
  await page.tab.waitForFunction(() => { const { left, right } = document.querySelector("#data-card")!.getBoundingClientRect(); return left >= 0 && right <= 400; });
  await picture("status-card-narrow", 400);
  await page.tab.keyboard.press("Escape");
});

test("company figures that come after the ratings are in the card the next time it's opened", async () => {
  figures = TUE;
  await opens(ROWS[4][1]);
  await says("Up to date");
  const figuresAre = (text: string) => page.tab.waitForFunction((wanted) => document.querySelectorAll("#data-card dd")[2]?.textContent!.startsWith(wanted), text);
  await line().click();
  await figuresAre("Tue, 22 Dec");
  await page.tab.keyboard.press("Escape");
  figures = null;
  await line().click();
  await figuresAre("Wed, 23 Dec");
  await page.tab.keyboard.press("Escape");
});

test("a change to up to date is heard, a page that opens with it isn't", async () => {
  const heard = () => opened("#late-said").textContent();
  await opens(ROWS[4][1]);
  await says("Up to date");
  assert.equal(await heard(), "");
  await opens(ROWS[1][1]);
  await says(ROWS[1][2]);
  assert.equal(await heard(), "");
  day = WED;
  // The page's own look at home comes every half minute.
  await page.tab.waitForFunction(() => document.querySelector("#late-said")!.textContent === "Up to date", null, { timeout: 45_000 });
});

test("the last stocks' prices make it up to date, on the open page too", async () => {
  await opens(ROWS[6][1]);
  await says(ROWS[6][2]);
  await line().click();
  await opened("#data-card dd").first().waitFor();
  assert.equal(await opened("#data-card dd").first().textContent(), "Wed, 23 Dec, close · 12 stocks to come");
  await picture("status-lacking-card", 260);
  await page.tab.keyboard.press("Escape");
  lacking = 0;
  await page.tab.waitForFunction(() => document.querySelector<HTMLElement>("#late")!.innerText.trim() === "Up to date", null, { timeout: 45_000 });
});

test("with a group open nothing is waited for", async () => {
  await opens(ROWS[7][1]);
  await says(ROWS[7][2]);
  await page.tab.evaluate((group) => { location.hash = group; }, encodeURIComponent(groupSymbol("Computers and hardware")));
  await says("Live · ratings from Tue");
});

test("on a past day the line stays away", async () => {
  await page.open(`${desk.site}?past#${FIRST}@2026-12-10`);
  await page.tab.waitForFunction(() => /2026/.test(document.querySelector("#today")!.textContent!));
  await page.tab.waitForFunction(() => document.querySelector("#late-said"));
  assert.ok(await line().isHidden());
  assert.deepEqual(page.errors, []);
});

test("late in the evening, already the next day elsewhere, the day to show is at most today's in New York", async () => {
  await opens({ now: at("21:30"), day: WED });
  await page.tab.locator("#today").click();
  assert.equal(await page.tab.getByLabel("Day to show").getAttribute("max"), WED);
});
