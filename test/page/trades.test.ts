// The open stock trade by trade while the market is open: `npm run test:page`.
import assert from "node:assert/strict";
import { after, before, test } from "node:test";
import { setTimeout as sleep } from "node:timers/promises";
import type { WebSocketRoute } from "playwright-core";
import { closedAt, isSession } from "../../src/shared/calendar.ts";
import type { LiveQuote } from "../../src/shared/live.ts";
import { openBrowser, type Page } from "../../scripts/browser.ts";
import { message } from "../trades.ts";
import { openDesk, STOCKS } from "./desk.ts";

const [first, second, third] = STOCKS.map((s) => s.symbol) as [string, string, string];
/** The session after the last day that the made-up prices have, an hour and a minute before its close. */
const DAY = (() => {
  for (let at = Date.now(); ; at += 86_400_000) { const day = new Date(at).toISOString().slice(0, 10); if (isSession(day)) return day; }
})();
const NOW = closedAt(DAY) - 61 * 60_000;
/** The first stock's last close; and a price that is to it as `x` is to 20. */
let close = 0;
const as = (x: number) => Number(((close * x) / 20).toFixed(2)), text = (x: number) => as(x).toFixed(2);
const asked: string[] = [], questions: (string | null)[] = [];
/** What the server says of the first stock's day; it has nothing of the second's yet. */
let said = { x: 20, at: NOW - 30_000 }, minutes = 0, fetched = NOW, beside: Record<string, LiveQuote> = {};
const answer = (open: string | null) => ({
  phase: "open", quotes: { [first]: { price: as(said.x), change: 0, at: said.at }, ...beside },
  today: open === first ? { symbol: first, bar: { time: DAY, open: as(20.1), high: as(20.2), low: as(19.8), close: as(said.x), volume: 1000, partial: true }, previousClose: close, at: said.at } : null,
});
let desk: Awaited<ReturnType<typeof openDesk>>, page: Page, stream: WebSocketRoute | undefined;
before(async () => {
  desk = await openDesk([], { files: true });
  close = ((await (await fetch(`${desk.site}api/history/${first}`)).json()) as { bars: { close: number }[] }).bars.at(-1)!.close;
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
    const start = Math.floor(NOW / 300_000) * 300, bars = [600, 300, 0].map((back) => ({ at: start - back, open: as(20), high: as(20.1), low: as(19.9), close: as(20), volume: 100 }));
    return route.fulfill({ json: { symbol: first, every: 5, previousClose: close, bars, fetchedAt: new Date(fetched).toISOString() } });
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
/** Trades of the first stock, a second apart, `after` so many seconds. */
const trades = (after: number, ...xs: number[]) => xs.forEach((x, i) => stream!.send(message({ name: first, price: as(x), change: as(x) - close, at: NOW + 1000 * (after + i), hours: 1 })));
const textOf = (at: string) => page.tab.locator(at).innerText().then((found) => found.replace(/\s+/g, " "));
const legend = () => textOf("#legend"), row = () => textOf(`#tablewrap tr[data-symbol="${first}"]`);
const has = (found: string, ...parts: string[]) => { for (const part of parts) assert.ok(found.includes(part), `${part} in: ${found}`); };

test("each trade moves the price, the chart's last bar and the row, and stretches the day", async () => {
  await until(() => asked.length > 0);
  // The open stock first, then the rows.
  const { subscribe } = JSON.parse(asked[0]!) as { subscribe: string[] };
  assert.deepEqual([asked.length, subscribe[0], [...subscribe].sort()], [1, first, STOCKS.map((s) => s.symbol).sort()]);
  await until(async () => (await legend()).includes(`C ${text(20)}`));
  trades(1, 20.5, 19.6, 20.3);
  await until(async () => (await legend()).includes(`C ${text(20.3)}`));
  has(await legend(), `${DAY} O ${text(20.1)} H ${text(20.5)} L ${text(19.6)} C ${text(20.3)} +1.`, "Vol 1.0K so far today");
  has(await textOf("#last"), text(20.3), "Today so far");
  has(await row(), text(20.3));
});

test("the figures over the chart go with the price, and none is cut off", async () => {
  await page.tab.setViewportSize({ width: 1456, height: 900 });
  const value = /\$[\d.]+[MBT]/.exec(await row())?.[0];
  has(await textOf("#facts"), `Market value ${value}`, "Prior volume against its 50-day average");
  const cut = await page.tab.evaluate(() => {
    const { right, bottom } = document.querySelector("#facts")!.getBoundingClientRect();
    return [...document.querySelectorAll("#facts dt, #facts dd")].filter((on) => { const box = on.getBoundingClientRect(); return box.right > right || box.bottom > bottom || on.scrollWidth > on.clientWidth + 1; }).map((on) => on.textContent);
  });
  assert.deepEqual(cut, []);
  if (process.env.PICTURES) await page.tab.locator("#masthead").screenshot({ path: `${process.env.PICTURES}/figures.png` });
  await page.tab.setViewportSize({ width: 1440, height: 900 });
});

test("one that's far off doesn't show, and an older answer of the server's doesn't take the price back", async () => {
  trades(4, 55);
  const before = questions.length;
  await page.tab.clock.runFor(61_000);
  await until(() => questions.length > before);
  await page.tab.clock.runFor(500);
  has(await legend(), `H ${text(20.5)} L ${text(19.6)} C ${text(20.3)}`);
  has(await row(), text(20.3));
});

test("a row keeps its price where the next answer has an older one", async () => {
  const cell = () => textOf(`#tablewrap tr[data-symbol="${second}"]`);
  const answered = async (price: number, at: number) => {
    beside = { [second]: { price, change: 1, at } };
    const before = questions.length;
    await until(() => questions.slice(before).filter((open) => open === null).length > 1);
  };
  await answered(77.31, NOW);
  has(await cell(), "77.31");
  await answered(76.42, NOW - 300_000);
  has(await cell(), "77.31");
  await answered(78.53, NOW + 1000);
  has(await cell(), "78.53");
  beside = {};
});

test("the other rows move with their trades too, over the same connection", async () => {
  const cell = (symbol: string) => textOf(`#tablewrap tr[data-symbol="${symbol}"]`), shown = await textOf("#last"), others = [second, third];
  for (const [i, name] of others.entries()) for (const [j, price] of [40, 41.25 + i].entries()) stream!.send(message({ name, price, change: 1, at: NOW + 2000 + j, hours: 1 }));
  // Both stocks have a price of their own already, or none of today.
  for (const [i, name] of others.entries()) for (const [j, price] of [41.25 + i, 41.5 + i].entries()) stream!.send(message({ name, price, change: 1, at: NOW + 3000 + j, hours: 1 }));
  await until(async () => (await cell(second)).includes("41.50") && (await cell(third)).includes("42.50"));
  assert.equal(await textOf("#last"), shown);
  assert.equal(asked.length, 1);
});

test("the legend stays with the day under the pointer", async () => {
  const box = (await page.tab.locator("#chart").boundingBox())!;
  await page.tab.mouse.move(box.x + box.width / 3, box.y + box.height / 2);
  await until(async () => !(await legend()).startsWith(DAY));
  const pointed = await legend();
  // Whatever it says meanwhile, also for a moment.
  await page.tab.evaluate(() => {
    const said = new Set<string>(), box = document.querySelector("#legend")!;
    new MutationObserver(() => said.add(box.textContent!.slice(0, 10))).observe(box, { childList: true, subtree: true });
    Object.assign(window, { said });
  });
  said = { x: 20.3, at: NOW + 3000 };
  trades(90, 20.6);
  await until(async () => (await textOf("#last")).includes(text(20.6)));
  // The server's next answer draws all of it anew.
  const count = questions.length;
  await until(() => questions.slice(count).includes(first));
  await page.tab.clock.runFor(500);
  assert.equal(await legend(), pointed);
  assert.deepEqual(await page.tab.evaluate(() => [...(window as unknown as { said: Set<string> }).said].filter((day) => day)), [pointed.slice(0, 10)]);
  await page.tab.mouse.move(5, 5);
  await until(async () => (await legend()).startsWith(DAY));
  has(await legend(), `C ${text(20.6)}`);
});

test("a hundred trades drawn one by one take little of the page's time", async () => {
  const start = await page.worked();
  for (let i = 0; i < 100; i++) {
    const x = 20.2 + (i % 5) / 10;
    trades(91 + i / 100, x);
    await until(async () => (await textOf("#last")).includes(text(x)));
  }
  const each = (await page.worked() - start) / 100;
  console.log(`${each.toFixed(1)} ms a trade, the test's own looking included`);
  assert.ok(each < 100, `${each} ms`);
});

/** Until the server was asked about the minutes again. It says the stock has moved, as only then they're asked for. */
async function nextMinutes(x: number, after: number) {
  const count = minutes;
  said = { x, at: NOW + 1000 * after };
  for (let i = 0; i < 700 && minutes === count; i++) { await page.tab.clock.runFor(100); await sleep(2); }
  assert.ok(minutes > count);
  await sleep(200);
}

test("within the day the last bar moves too, without asking for minutes each time", async () => {
  fetched = await page.tab.evaluate(() => Date.now());
  await page.tab.locator("#minutes-button").click();
  await page.tab.locator('#minutes button[data-t="5"]').click();
  await until(async () => (await legend()).includes(" ET O"));
  const count = minutes, before = questions.length;
  assert.equal(count, 1);
  // The next answer about the stock comes within seconds, and doesn't fetch them once more.
  await until(() => questions.slice(before).includes(first));
  await page.tab.clock.runFor(500);
  assert.equal(minutes, count);
  const now = Math.max(95, (await page.tab.evaluate(() => Date.now()) - NOW) / 1000);
  trades(now, 20.4, 20.8, 20.5);
  await until(async () => (await legend()).includes(`C ${text(20.5)}`));
  has(await legend(), `H ${text(20.8)}`);
  assert.equal(minutes, count);
  // The next answer about the minutes knows nothing of these trades yet.
  await nextMinutes(20.4, now);
  has(await legend(), `H ${text(20.8)}`, `C ${text(20.5)}`);
  // One fetched well after them, as after a gap in the stream, isn't taken back to them.
  fetched = NOW + 1000 * (now + 30);
  await nextMinutes(20.45, now + 1);
  has(await legend(), `C ${text(20)}`);
  // Another stock and back: the minutes kept from before are drawn at once, and newer ones come with the next answer.
  const open = (symbol: string) => page.tab.locator(`#tablewrap tr[data-symbol="${symbol}"]`).click();
  const drawn = async (symbol: string) => page.tab.waitForFunction((name) => document.querySelector("#title")?.textContent?.startsWith(name) && document.querySelector("#chartside:not(.waiting) #legend"), symbol);
  await open(STOCKS[3]!.symbol);
  await drawn(STOCKS[3]!.symbol);
  await page.tab.clock.runFor(60_000);
  await open(first);
  await drawn(first);
  const back = minutes, answers = questions.length;
  await until(() => questions.slice(answers).includes(first));
  await page.tab.clock.runFor(500);
  // The page's clock stands still here: 20 seconds later they'd come in any case.
  for (let i = 0; i < 100 && minutes === back; i++) await sleep(20);
  assert.equal(minutes, back + 1);
});

test("going fast from stock to stock loses no trade: not the open one's just before a step, nor a row's just before it's opened", async () => {
  const other = STOCKS[3]!.symbol, open = (symbol: string) => page.tab.locator(`#tablewrap tr[data-symbol="${symbol}"]`).click();
  const cell = () => textOf(`#tablewrap tr[data-symbol="${other}"]`), at = await page.tab.evaluate(() => Date.now());
  const price = Number(/[\d,]+\.\d+/.exec(await cell())![0].replace(",", ""));
  // The page's clock stands still meanwhile, so nothing is drawn before the step.
  stream!.send(message({ name: first, price: as(20.7), change: as(20.7) - close, at: at + 1000, hours: 1 }));
  stream!.send(message({ name: other, price: price * 1.01, change: price * 0.01, at: at + 1000, hours: 1 }));
  await sleep(300);
  await open(other);
  await page.tab.clock.runFor(2000);
  await until(async () => (await row()).includes(text(20.7)));
  has(await row(), text(20.7));
  has(await cell(), (price * 1.01).toFixed(2));
  await open(first);
});

test("a stock without a day yet has the server asked, and no bar made up", async () => {
  await page.tab.locator(`#tablewrap tr[data-symbol="${second}"]`).click();
  // Its own prices have to be there first, or the line is still empty.
  await until(async () => (await textOf("#last")).includes("At the close"));
  await page.tab.clock.runFor(1000);
  assert.equal(asked.length, 1, "it was followed already, as a row");
  // A slow computer still has the line above the chart to fill.
  await until(async () => (await textOf("#last")) !== "");
  const before = questions.length, shown = await textOf("#last");
  stream!.send(message({ name: second, price: 31, change: 1, at: NOW + 100_000, hours: 1 }));
  await until(() => questions.length > before);
  assert.ok(questions.includes(second));
  assert.equal(await textOf("#last"), shown);
  assert.deepEqual(page.errors, []);
});

test("a stock opened from the table has the row's price above the chart at once", async () => {
  const price = Number(((await (await fetch(`${desk.site}api/history/${third}`)).json()) as { bars: { close: number }[] }).bars.at(-1)!.close.toFixed(2)), now = (price * 1.01).toFixed(2);
  beside = { [third]: { price: Number(now), change: 1, at: NOW + 200_000, soFar: { high: price * 1.02, low: price * 0.99, volume: 4000 } } };
  const cell = () => textOf(`#tablewrap tr[data-symbol="${third}"]`);
  await until(async () => (await cell()).includes(now));
  const before = questions.length;
  // The server's own answer has no day of it, so what shows is the row's.
  await page.tab.locator(`#tablewrap tr[data-symbol="${third}"]`).click();
  await page.tab.waitForFunction((name) => document.querySelector("#title")?.textContent?.startsWith(name) && document.querySelector("#chartside:not(.waiting) #legend"), third);
  has(await textOf("#last"), now, "Today so far", "(+1.0");
  await page.tab.clock.runFor(1000);
  await until(() => questions.slice(before).includes(third));
  beside = {};
  assert.deepEqual(page.errors, []);
});

test("the script fetched once the page has opened also prepares what's printed", async () => {
  await page.tab.evaluate(() => window.dispatchEvent(new Event("beforeprint")));
  assert.equal(await page.tab.locator("#paper canvas, #paper table").count(), 1);
  await page.tab.evaluate(() => window.dispatchEvent(new Event("afterprint")));
  assert.equal(await page.tab.locator("#paper").count(), 0);
  assert.ok(await page.tab.locator("#print-chart svg").count());
  // The chart, at the size of paper and on white; the one on the screen is as before.
  const size = () => page.tab.evaluate(() => { const { clientWidth, clientHeight } = document.querySelector("#chart canvas")!; return [clientWidth, clientHeight]; }), before = await size();
  const [width, height, corner] = await page.tab.evaluate(() => {
    window.print = () => window.dispatchEvent(new Event("beforeprint"));
    document.querySelector<HTMLElement>("#print-chart")!.click();
    const picture = document.querySelector<HTMLCanvasElement>("#paper canvas")!;
    return [picture.width / devicePixelRatio, picture.height / devicePixelRatio, [...picture.getContext("2d")!.getImageData(2, 2, 1, 1).data].join()];
  });
  assert.deepEqual([width, height, corner], [1300, 790, "255,255,255,255"]);
  await page.tab.evaluate(() => window.dispatchEvent(new Event("afterprint")));
  assert.deepEqual(await size(), before);
});

test("where that script can't be had at first, it's fetched again a minute later", async () => {
  let refused = 0;
  await page.tab.route("**/part-*.js", async (route) => {
    const response = await route.fetch();
    if (refused || !(await response.text()).includes(" as setupPrinting")) return route.fulfill({ response });
    refused++;
    return route.abort();
  });
  const before = asked.length;
  await page.tab.reload({ waitUntil: "commit" });
  await until(() => refused > 0);
  await sleep(200);
  assert.equal(asked.length, before);
  await page.tab.clock.runFor(61_000);
  await until(() => asked.length > before);
});
