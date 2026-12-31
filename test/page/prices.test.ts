// The two prices at the end of the band: `npm run test:page`. PICTURES names a folder for what they look like.
import assert from "node:assert/strict";
import { after, before, test } from "node:test";
import { setTimeout as sleep } from "node:timers/promises";
import type { WebSocketRoute } from "playwright-core";
import { newYork, sessionBefore } from "../../src/shared/calendar.ts";
import { openBrowser, type Page } from "../../scripts/browser.ts";
import { message } from "../trades.ts";
import { openDesk, STOCKS } from "./desk.ts";

const [first, second, third, fourth, fifth] = STOCKS.map((s) => s.symbol) as [string, string, string, string, string];
/** 23:27 in New York, of the latest day before this one that leads into a session. */
const NIGHT = (() => {
  let at = Math.floor(Date.now() / 86_400_000) * 86_400_000 + (4 * 60 + 27) * 60_000;
  if (at > Date.now()) at -= 86_400_000;
  for (;; at -= 86_400_000) {
    const { day } = newYork(at + 5 * 3_600_000);
    if (sessionBefore(new Date(Date.parse(day) + 86_400_000).toISOString().slice(0, 10)) === day) return at;
  }
})();
const asked: string[] = [];
/** The stocks' own last closes; and a price that is to one as `x` is to 1. */
const closes: Record<string, number> = {};
const at = (symbol: string, x: number) => Number((closes[symbol]! * x).toFixed(2));
/** Such a price as the band has it, with its change. */
const shown = (symbol: string, x: number) => { const price = at(symbol, x), close = closes[symbol]!; return `${price.toFixed(2)} +${(price - close).toFixed(2)} (+${((price / close - 1) * 100).toFixed(1)}%)`; };
/** What Yahoo's close for the fourth is to its real one: before a split of 1:20 has come into it, a twentieth. */
let onOld = 20, fourths = 0;
/** When the fifth traded, twenty times as high: its split has come into neither close. */
let when: "night" | "after" = "night", fifths = 0, marked = 0;
let rows: string[] = [];
let desk: Awaited<ReturnType<typeof openDesk>>, page: Page, stream: WebSocketRoute | undefined;
before(async () => {
  // With the rules it has online, which the frame has to get along with.
  desk = await openDesk([], { files: true });
  for (const symbol of [first, second, third, fourth, fifth]) closes[symbol] = ((await (await fetch(`${desk.site}api/history/${symbol}`)).json()) as { bars: { close: number }[] }).bars.at(-1)!.close;
  page = await openBrowser(1440, 900);
  page.tab.setDefaultTimeout(20_000);
  await page.tab.clock.install({ time: NIGHT });
  await page.tab.route("**/api/live", (route) => {
    const { open, symbols } = route.request().postDataJSON() as { open: string | null; symbols: string[] };
    if (!open) rows = symbols;
    // The third is answered only as a row.
    if (open === third) return;
    if (open === fourth) fourths++;
    if (open === fifth) fifths++;
    const outside = open === second ? { symbol: second, when: "night", price: at(second, 1.025), close: closes[second], at: NIGHT, untimed: true }
      : open === fourth ? { symbol: fourth, when: "night", price: at(fourth, 1.02), close: closes[fourth]! / onOld, at: NIGHT }
      : open === fifth ? { symbol: fifth, when, price: at(fifth, 20), close: closes[fifth], at: NIGHT } : undefined;
    return route.fulfill({ json: { phase: "closed", quotes: {}, today: null, outside, ...(!open && { outsides: [{ symbol: third, when: "night", price: at(third, 1.03), close: closes[third], at: NIGHT - 300_000 }] }) } });
  });
  // As the night's file says it. Many together come zipped, so each is asked for by itself here.
  await page.tab.route("**/n/*/stocks/*", (route) => route.fulfill({ status: 404 }));
  await page.tab.route(`**/n/*/stock/${fifth}`, async (route) => {
    const answer = await route.fetch();
    marked++;
    await route.fulfill({ json: { ...await answer.json() as object, wasCut: true } });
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

const says = (at: number) => page.tab.locator(`#last > div:nth-child(${at})`).innerText().then((text) => text.replace(/\s+/g, " "));
/** What passes through the frame takes its time, which the page's own clock doesn't tell. */
async function until(isSo: () => boolean) {
  for (const end = Date.now() + 10_000; !isSo() && Date.now() < end;) await sleep(20);
}
async function soon(text: RegExp) {
  for (const end = Date.now() + 10_000; !text.test(await says(1)) && Date.now() < end;) await page.tab.clock.runFor(100);
}
const boxes = () => page.tab.evaluate(() => ["#last", "#last > div:last-child", "#facts", "#masthead"].map((of) => { const { x, width } = document.querySelector(of)!.getBoundingClientRect(); return [x, width]; }));
const picture = async (name: string) => { if (process.env.PICTURES) await page.tab.locator("#masthead").screenshot({ path: `${process.env.PICTURES}/${name}.png` }); };

test("a trade of the night comes in beside the last close, and nothing moves", async () => {
  const empty = await boxes();
  assert.equal(await says(1), "");
  assert.match(await says(2), /^\d+\.\d\d [+-]\d+\.\d\d \([+-]?\d+\.\d%\) At the close, .*[14]:00 PM ET$/, "1:00 PM on a short day");
  await page.tab.clock.runFor(300);
  await page.tab.waitForFunction(() => document.querySelectorAll("iframe[sandbox='allow-scripts'][credentialless]").length === 1);
  await until(() => asked.length > 0);
  assert.deepEqual(asked, [JSON.stringify({ subscribe: [first] })]);
  stream!.send(message({ name: first, price: at(first, 1.05), change: at(first, 1.05) - closes[first]!, at: NIGHT, hours: 4 }));
  await soon(/11:27/);
  assert.equal(await says(1), `${shown(first, 1.05)} Overnight, 11:27 PM ET`);
  assert.deepEqual(await boxes(), empty);
  await picture("night-1440");
});

test("another stock has its own, also where the ordinary answer gave no time, and the first keeps its trade", async () => {
  await page.tab.locator(`#tablewrap tr[data-symbol="${second}"]`).click();
  await page.tab.clock.runFor(400);
  await page.tab.waitForFunction(() => /Overnight$/.test(document.querySelector("#last")!.firstElementChild!.textContent!));
  assert.equal(await says(1), `${shown(second, 1.025)} Overnight`);
  await until(() => asked.length > 2);
  assert.deepEqual(asked.slice(1), [JSON.stringify({ unsubscribe: [first] }), JSON.stringify({ subscribe: [second] })]);
  await page.tab.locator(`#tablewrap tr[data-symbol="${first}"]`).click();
  await page.tab.waitForFunction(() => /11:27 PM/.test(document.querySelector("#last")!.firstElementChild!.textContent!));
  assert.equal(await says(1), `${shown(first, 1.05)} Overnight, 11:27 PM ET`);
});

test("a stock opened from the list has its price at once, from the answer about the rows", async () => {
  assert.ok(rows.includes(third), rows.join());
  await page.tab.locator(`#tablewrap tr[data-symbol="${third}"]`).click();
  // No clock runs here: nothing is asked for in between.
  await page.tab.waitForFunction((name) => document.querySelector("#title")!.textContent!.includes(name) && document.querySelector("#last")!.textContent, third);
  assert.equal(await says(1), `${shown(third, 1.03)} Overnight, 11:22 PM ET`);
  await page.tab.locator(`#tablewrap tr[data-symbol="${first}"]`).click();
});

test("one given beside a close from before a split isn't shown, and is once both are on the same shares", async () => {
  await page.tab.locator(`#tablewrap tr[data-symbol="${fourth}"]`).click();
  await page.tab.waitForFunction((name) => document.querySelector("#title")!.textContent!.includes(name) && document.querySelector("#last")!.textContent, fourth);
  for (const end = Date.now() + 10_000; !fourths && Date.now() < end;) await page.tab.clock.runFor(100);
  assert.ok(fourths);
  await sleep(200);
  await page.tab.clock.runFor(500);
  assert.equal(await says(1), "");
  assert.match(await says(2), /At the close/);
  onOld = 1;
  await soon(/11:27/);
  assert.equal(await says(1), `${shown(fourth, 1.02)} Overnight, 11:27 PM ET`);
  await page.tab.locator(`#tablewrap tr[data-symbol="${first}"]`).click();
});

test("before the bell none is shown of a stock that Yahoo has only the last days of, and after the close it is", async () => {
  await page.tab.locator(`#tablewrap tr[data-symbol="${fifth}"]`).click();
  await page.tab.waitForFunction((name) => document.querySelector("#title")!.textContent!.includes(name) && document.querySelector("#last")!.textContent, fifth);
  for (const end = Date.now() + 10_000; !fifths && Date.now() < end;) await page.tab.clock.runFor(100);
  assert.ok(fifths && marked);
  await sleep(200);
  await page.tab.clock.runFor(500);
  assert.equal(await says(1), "");
  assert.match(await says(2), /At the close/);
  when = "after";
  await soon(/After hours/);
  assert.match(await says(1), /After hours/);
  await page.tab.locator(`#tablewrap tr[data-symbol="${first}"]`).click();
});

test("in the night the rows next to those in view are asked for as well", async () => {
  await page.tab.setViewportSize({ width: 1440, height: 420 });
  await page.tab.clock.runFor(400);
  const inView = await page.tab.evaluate(() => {
    const { top, bottom } = document.querySelector("#tablewrap")!.getBoundingClientRect();
    return [...document.querySelectorAll<HTMLElement>("#tablewrap tr[data-symbol]")].filter((row) => { const box = row.getBoundingClientRect(); return box.bottom > top && box.top < bottom; }).length;
  });
  await until(() => rows.length > inView);
  assert.ok(rows.length > inView + 3, `${rows.length} asked for, ${inView} in view`);
});

test("with less room the figures go first, and both prices stay whole", async () => {
  // On a phone also in a wide font, and with the day before both times, as in the morning.
  const wide = async () => {
    await page.tab.addStyleTag({ content: "#last { font-family: 'DejaVu Sans', Verdana, sans-serif; letter-spacing: 0.4px; }" });
    await page.tab.evaluate(() => { document.querySelector("#last small")!.textContent = "After hours, 22 Dec, 5:57 PM ET"; });
  };
  for (const [width, isWide] of [[1100], [900], [390], [390, true], [320, true]] as const) {
    await page.tab.setViewportSize({ width, height: 900 });
    if (isWide) await wide();
    const whole = await page.tab.evaluate(() => [...document.querySelectorAll("#last > div")].every((block) => {
      const { left, right, bottom } = block.getBoundingClientRect(), band = document.querySelector("#masthead")!.getBoundingClientRect();
      return left >= 0 && right <= innerWidth && bottom <= band.bottom && block.scrollWidth <= block.clientWidth + 1;
    }));
    await picture(`night-${width}${isWide ? "-wide" : ""}`);
    assert.ok(whole, `at ${width}${isWide ? ", in a wide font" : ""}`);
  }
  assert.deepEqual(page.errors, []);
});
