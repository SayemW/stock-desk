// The open stock trade by trade while the market is open: `npm run test:page`.
import assert from "node:assert/strict";
import { after, before, test } from "node:test";
import { setTimeout as sleep } from "node:timers/promises";
import type { WebSocketRoute } from "playwright-core";
import { closedAt, sessionBefore } from "../../src/shared/calendar.ts";
import { openBrowser, type Page } from "../../scripts/browser.ts";
import { message } from "../trades.ts";
import { openDesk, STOCKS } from "./desk.ts";

const [first, second] = STOCKS.map((s) => s.symbol) as [string, string];
/** The last day that the made-up prices have, an hour and a minute before its close, as if it were still trading. */
const DAY = sessionBefore(new Date().toISOString().slice(0, 10)), NOW = closedAt(DAY) - 61 * 60_000;
const asked: string[] = [], questions: (string | null)[] = [];
/** What the server says of the first stock's day; it has nothing of the second's yet. */
let said = { price: 20, at: NOW - 30_000 }, minutes = 0;
const answer = (open: string | null) => ({
  phase: "open", quotes: { [first]: { price: said.price, change: 0, at: said.at } },
  today: open === first ? { symbol: first, bar: { time: DAY, open: 20, high: 20.2, low: 19.8, close: said.price, volume: 1000, partial: true }, previousClose: 20, at: said.at } : null,
});
let desk: Awaited<ReturnType<typeof openDesk>>, page: Page, stream: WebSocketRoute | undefined;
before(async () => {
  desk = await openDesk([], { files: true });
  page = await openBrowser(1440, 900);
  page.tab.setDefaultTimeout(20_000);
  await page.tab.clock.install({ time: NOW });
  await page.tab.route("**/api/live", (route) => {
    const { open } = route.request().postDataJSON() as { open: string | null };
    questions.push(open);
    return route.fulfill({ json: answer(open) });
  });
  await page.tab.route("**/api/intraday/**", (route) => {
    minutes++;
    const start = Math.floor(NOW / 300_000) * 300, bars = [600, 300, 0].map((back) => ({ at: start - back, open: 20, high: 20.1, low: 19.9, close: 20, volume: 100 }));
    return route.fulfill({ json: { symbol: first, every: 5, previousClose: 20, bars, fetchedAt: new Date(NOW).toISOString() } });
  });
  await page.tab.routeWebSocket(/yahoo/, (socket) => {
    stream = socket;
    socket.onMessage((text) => { asked.push(String(text)); });
  });
  await page.open(`${desk.site}#${first}`);
  await page.tab.waitForFunction(() => /Composite\s*\d/.test(document.querySelector("#ratings")?.textContent ?? ""));
});
after(async () => {
  await page?.close();
  desk?.close();
});

/** What passes through the frame takes its time, which the page's own clock doesn't tell. */
async function until(isSo: () => boolean | Promise<boolean>) {
  for (const end = Date.now() + 10_000; !await isSo() && Date.now() < end;) { await sleep(20); await page.tab.clock.runFor(100); }
}
const trades = (name: string, ...prices: number[]) => prices.forEach((price, i) => stream!.send(message({ name, price, change: price - 20, at: NOW + 1000 * (i + 1), hours: 1 })));
const textOf = (at: string) => page.tab.locator(at).innerText().then((text) => text.replace(/\s+/g, " "));
const legend = () => textOf("#legend");

test("each trade moves the price, the chart's last bar and the row, and stretches the day", async () => {
  await until(() => asked.length > 0);
  assert.deepEqual(asked, [JSON.stringify({ subscribe: [first] })]);
  await until(async () => (await legend()).includes("C 20.00"));
  trades(first, 20.5, 19.6, 20.31);
  await until(async () => (await legend()).includes("C 20.31"));
  assert.match(await legend(), new RegExp(`^${DAY} O 20.00 H 20.50 L 19.60 C 20.31 \\+1.[56]% Vol 1,?0*K?.* so far today`));
  assert.match(await textOf("#last"), /20\.31 \+0\.31 \(\+1\.[56]%\) Today so far/);
  assert.match(await textOf(`#tablewrap tr[data-symbol="${first}"]`), /20\.31/);
});

test("one that's far off doesn't show, and an older answer of the server's doesn't take the price back", async () => {
  trades(first, 55);
  const before = questions.length;
  await page.tab.clock.runFor(61_000);
  await until(() => questions.length > before);
  await page.tab.clock.runFor(500);
  assert.match(await legend(), /H 20\.50 L 19\.60 C 20\.31/);
  assert.match(await textOf(`#tablewrap tr[data-symbol="${first}"]`), /20\.31/);
});

test("the legend stays with the day under the pointer", async () => {
  const box = (await page.tab.locator("#chart").boundingBox())!;
  await page.tab.mouse.move(box.x + box.width / 3, box.y + box.height / 2);
  await until(async () => !(await legend()).startsWith(DAY));
  const pointed = await legend();
  said = { price: 20.31, at: NOW + 3000 };
  stream!.send(message({ name: first, price: 20.4, change: 0.4, at: NOW + 90_000, hours: 1 }));
  await until(async () => /20\.40/.test(await textOf("#last")));
  assert.equal(await legend(), pointed);
  await page.tab.mouse.move(5, 5);
  await until(async () => (await legend()).startsWith(DAY));
  assert.match(await legend(), /C 20\.40/);
});

test("within the day the last bar moves too, without asking for minutes each time", async () => {
  await page.tab.locator("#minutes-button").click();
  await page.tab.locator('#minutes button[data-t="5"]').click();
  await until(async () => (await legend()).includes("in New York"));
  const count = minutes;
  for (const [i, price] of [20.45, 20.55, 20.5].entries()) stream!.send(message({ name: first, price, change: 0.4, at: NOW + 95_000 + i, hours: 1 }));
  await until(async () => (await legend()).includes("C 20.50"));
  assert.match(await legend(), /H 20\.55 .*C 20\.50/);
  assert.equal(minutes, count);
});

test("a stock without a day yet has the server asked, and no bar made up", async () => {
  await page.tab.locator(`#tablewrap tr[data-symbol="${second}"]`).click();
  await until(() => asked.at(-1) === JSON.stringify({ subscribe: [second] }));
  await page.tab.clock.runFor(1000);
  const before = questions.length, shown = await textOf("#last");
  stream!.send(message({ name: second, price: 31, change: 1, at: NOW + 100_000, hours: 1 }));
  await until(() => questions.length > before);
  assert.ok(questions.includes(second));
  assert.equal(await textOf("#last"), shown);
  assert.deepEqual(page.errors, []);
});
