// The lines on the chart and the strips under it: each keeps its place and height, and its newest value goes with the price: `npm run test:page`.
import assert from "node:assert/strict";
import { after, before, test } from "node:test";
import { setTimeout as sleep } from "node:timers/promises";
import type { WebSocketRoute } from "playwright-core";
import { closedAt, isSession } from "../../src/shared/calendar.ts";
import { linesOf } from "../../src/shared/indicators.ts";
import type { Indicator } from "../../src/shared/lines.ts";
import { aggregate } from "../../src/shared/series.ts";
import type { Bar } from "../../src/shared/types.ts";
import { openBrowser, type Page } from "../../scripts/browser.ts";
import { message } from "../trades.ts";
import { FUND, openDesk, STOCKS } from "./desk.ts";

const [first, second, short] = STOCKS.map((s) => s.symbol) as [string, string, string];
/** The session after the last day that the made-up prices have, an hour and a minute before its close. */
const DAY = (() => {
  for (let at = Date.now(); ; at += 86_400_000) { const day = new Date(at).toISOString().slice(0, 10); if (isSession(day)) return day; }
})();
const NOW = closedAt(DAY) - 61 * 60_000;
/** On the price, then the three strips, as they are put on below. */
const CHOSEN: Indicator[] = [{ kind: "sma", values: [50, 0, 0], color: 0 }, { kind: "rsi", values: [14], color: 1 }, { kind: "macd", values: [12, 26, 9], color: 2 }, { kind: "atr", values: [14], color: 3 }];
/** The strips' colours in the order they stand in. */
const STRIPS = ["#8800cc", "#4da6ff", "#001166"];

let desk: Awaited<ReturnType<typeof openDesk>>, page: Page, stream: WebSocketRoute | undefined, bars: Bar[] = [], answered = 0;
const last = () => bars.at(-1)!.close;
const today = (close: number): Bar => ({ time: DAY, open: last(), high: Math.max(last(), close), low: Math.min(last(), close), close, volume: 1000, partial: true });
before(async () => {
  desk = await openDesk([], { files: true, lengths: { [short]: 150 } });
  ({ bars } = (await (await fetch(`${desk.site}api/history/${first}`)).json()) as { bars: Bar[] });
  page = await openBrowser(1440, 1000);
  page.tab.setDefaultTimeout(20_000);
  await page.tab.clock.install({ time: NOW });
  await page.tab.route("**/api/live", (route) => {
    const { open } = route.request().postDataJSON() as { open: string | null };
    if (open) answered++;
    return route.fulfill({ json: { phase: "open", quotes: {}, today: open === first ? { symbol: first, bar: today(last()), previousClose: last(), at: NOW - 30_000 } : null } });
  });
  await page.tab.route("**/api/intraday/**", (route) => route.fulfill({ json: minutes() }));
  await page.tab.routeWebSocket(/yahoo/, (socket) => { socket.onMessage(() => { stream = socket; }); });
  await page.open(`${desk.site}#${first}`);
  await opened(first);
});
after(async () => {
  await page?.close();
  desk?.close();
});

/** Bars of five minutes up to the one that's trading. */
function minutes() {
  const end = Math.floor(NOW / 300_000) * 300;
  const held = Array.from({ length: 60 }, (_, i) => { const close = times(1 + Math.sin(i) / 100); return { at: end - (59 - i) * 300, open: close, high: times(1.02), low: times(0.98), close, volume: 100 }; });
  return { symbol: first, every: 5, previousClose: last(), bars: held, fetchedAt: new Date(NOW).toISOString() };
}

/** What passes through the frame takes its time, which the page's own clock doesn't tell. */
async function until(isSo: () => boolean | Promise<boolean>, step = 100) {
  for (const end = Date.now() + 10_000; !await isSo() && Date.now() < end;) { await sleep(20); await page.tab.clock.runFor(step); }
}
async function opened(symbol: string) {
  await until(() => page.tab.evaluate((s) => !!document.querySelector("#title")?.textContent?.startsWith(`${s} `) && !!document.querySelector("#chartside:not(.waiting) #legend span"), symbol));
  await page.tab.clock.runFor(1000);
}
async function open(symbol: string) {
  await page.tab.evaluate((s) => { location.hash = `#${s}`; }, symbol);
  await opened(symbol);
}

/** The strips from top to bottom, each with its height: found by the colour of its line. */
const strips = () => page.tab.evaluate((colours) => [...document.querySelectorAll("#chart tr")].flatMap((row) => {
  const found = new Set<string>();
  for (const canvas of row.querySelectorAll("canvas")) {
    if (!canvas.width || !canvas.height) continue;
    const { data } = canvas.getContext("2d")!.getImageData(0, 0, canvas.width, canvas.height);
    for (let i = 0; i < data.length; i += 4) if (data[i + 3] === 255) found.add(`#${[data[i]!, data[i + 1]!, data[i + 2]!].map((part) => part.toString(16).padStart(2, "0")).join("")}`);
  }
  const colour = colours.find((one) => found.has(one));
  return colour ? [`${colour} ${Math.round(row.getBoundingClientRect().height)}`] : [];
}), STRIPS);

const legend = () => page.tab.locator("#legend").innerText().then((text) => text.replace(/\s+/g, " "));
/** What the legend says of an indicator, as numbers. */
async function said(label: string) {
  const found = (await legend()).split(`${label} `)[1] ?? "";
  return (/^[-−\d.,/ ]+/.exec(found)?.[0] ?? "").replaceAll("−", "-").replaceAll(",", "").split("/").map(Number);
}
const has = (found: string, part: string) => assert.ok(found.includes(part), `${part} in: ${found}`);
const LABELS = ["SMA 50", "RSI 14", "MACD 12/26/9", "ATR 14"];

/** Puts them on by the menu. */
async function putOn() {
  await page.tab.locator("#indicators > button").first().click();
  const adds = page.tab.getByRole("dialog", { name: "Indicators", exact: true }).locator(".adds button");
  await adds.first().waitFor();
  for (const name of [/simple average/i, /RSI/, /MACD/, /true range/i]) {
    await adds.filter({ hasText: name }).click();
    await page.tab.getByRole("button", { name: "Done" }).click();
  }
  await page.tab.keyboard.press("Escape");
  await page.tab.clock.runFor(1000);
}
/** What the lines are at the latest bar, worked out from all bars, as the legend writes them. */
const ends = (all: Parameters<typeof linesOf>[1]) => CHOSEN.map((one) => linesOf(one, all).filter(({ as }) => as !== "columns").map(({ values }) => values.at(-1)!));
async function areRight(all: Parameters<typeof linesOf>[1], where: string) {
  const right = ends(all);
  for (const [i, label] of LABELS.entries()) for (const [j, value] of (await said(label)).entries()) {
    assert.ok(Math.abs(value - right[i]![j]!) <= (label.startsWith("RSI") ? 0.051 : 0.0051), `${label} is ${value}, not ${right[i]![j]}: ${where}`);
  }
}
/** The strips as drawn, each as a picture. */
const pictures = () => page.tab.evaluate(() => [...document.querySelectorAll("#chart tr")].map((row) => [...row.querySelectorAll("canvas")].map((canvas) => (canvas.width && canvas.height ? canvas.toDataURL() : "")).join()));

test("three strips keep their order and height from stock to stock and after a reload", async () => {
  await putOn();
  const put = await strips();
  assert.deepEqual(put.map((strip) => strip.split(" ")[0]), STRIPS);
  for (const symbol of [second, short, FUND.symbol, first]) {
    await open(symbol);
    assert.deepEqual(await strips(), put, symbol);
  }
  stream = undefined;
  await page.tab.reload();
  await opened(first);
  assert.deepEqual(await strips(), put, "after a reload");
});

/** A trade of the first stock, so many seconds after the page was opened; done once the legend has its price. The server's answers never have it. */
async function trade(price: number, after: number) {
  stream!.send(message({ name: first, price, change: price - last(), at: NOW + 1000 * after, hours: 1 }));
  await until(async () => (await legend()).includes(`C ${price.toFixed(2)}`), 50);
  has(await legend(), `C ${price.toFixed(2)}`);
}
const times = (by: number) => Number((last() * by).toFixed(2));

test("each trade moves the ends of the averages and of all strips", async () => {
  await until(() => !!stream && answered > 0);
  await until(async () => (await legend()).startsWith(DAY));
  await areRight([...bars, today(last())], "before a trade");
  const before = await pictures(), price = times(1.02), all = [...bars, today(price)];
  await trade(price, 1);
  await areRight(all, "after a trade");
  has(await legend(), `50 avg ${ends(all)[0]![0]!.toFixed(2)}`);
  await page.tab.clock.runFor(100);
  // The prices and the three strips; the volume and the figures have nothing new.
  assert.equal((await pictures()).filter((picture, i) => picture !== before[i]).length, 1 + STRIPS.length);
});

test("the same in weeks and within the day", async () => {
  await page.tab.locator('#timeframes [data-t="W"]').click();
  await page.tab.clock.runFor(500);
  await trade(times(1.03), 20);
  await areRight(aggregate([...bars, { ...today(times(1.03)), low: last() }], "W"), "in weeks");
  await page.tab.locator("#minutes-button").click();
  await page.tab.locator('#timeframes [data-t="5"]').click();
  await until(() => page.tab.locator("#chartside.within").isVisible());
  await page.tab.clock.runFor(500);
  await trade(times(1.04), 40);
  const { bars: held } = minutes(), end = { ...held.at(-1)!, high: times(1.04), close: times(1.04) };
  await areRight([...held.slice(0, -1), end], "within the day");
});
