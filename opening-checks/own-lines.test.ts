// The averages, bands, RSI, MACD, ATR and ADR, each held after a made-up trade against its value worked out anew. Prints ok or BAD.
import assert from "node:assert/strict";
import { after, before, test } from "node:test";
import { setTimeout as sleep } from "node:timers/promises";
import type { WebSocketRoute } from "playwright-core";
import { closedAt, isSession } from "../src/shared/calendar.ts";
import { linesOf } from "../src/shared/indicators.ts";
import type { Indicator } from "../src/shared/lines.ts";
import { aggregate } from "../src/shared/series.ts";
import type { Bar } from "../src/shared/types.ts";
import { openBrowser, type Page } from "../scripts/browser.ts";
import { message } from "../test/trades.ts";
import { FUND, openDesk, STOCKS } from "../test/page/desk.ts";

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


import { keptForm, READY, barsOf } from "../src/shared/lines.ts";
import { labelOf } from "../src/shared/indicators.ts";
const SETS: Indicator[][] = [
  [...READY, { kind: "ema", values: [21, 2, 1], color: 0 }, { kind: "sma", values: [10, 5, 0], color: 1 }, { kind: "bands", values: [20, 2], color: 2 }, { kind: "ema", values: [30, 1, 0], color: 8 },
    { kind: "rsi", values: [14], color: 3, strip: true }, { kind: "macd", values: [12, 26, 9], color: 4, strip: true, width: 3 }, { kind: "atr", values: [14], color: 5, strip: true }],
  [{ kind: "adr", values: [21, 0], color: 0, strip: true }, { kind: "adr", values: [10, 1], color: 1, strip: true }, { kind: "sma", values: [20, 3, 0], color: 2, paint: "#ff0000" }],
];
const times = (by: number) => Number((last() * by).toFixed(2));
const legendEnds = async (one: Indicator, tf: "D" | "W" | "M" | "") => said(labelOf(one, tf));
for (const [n, set] of SETS.entries()) test(`set ${n}`, async () => {
  await page.tab.evaluate((text) => localStorage.setItem("chart-lines", text), JSON.stringify(keptForm(set)));
  stream = undefined; await page.tab.reload(); await opened(first); await until(() => !!stream); await until(async () => (await legend()).startsWith(DAY));
  let by = 1.01 + n / 50, sec = 1 + n * 100;
  for (const tf of ["D", "W", "M", ""] as const) {
    if (tf) await page.tab.locator(`#timeframes [data-t="${tf}"]`).click();
    else { await page.tab.locator("#minutes-button").click(); await page.tab.locator('#timeframes [data-t="5"]').click(); await until(() => page.tab.locator("#chartside.within").isVisible()); }
    await page.tab.clock.runFor(600);
    const was = await Promise.all(set.map((one) => legendEnds(one, tf)));
    by += 0.004; sec += 10;
    const price = Number((last() * by).toFixed(2));
    stream!.send(message({ name: first, price, change: price - last(), at: NOW + 1000 * sec, hours: 1 }));
    await until(async () => (await legend()).includes(`C ${price.toFixed(2)}`), 50);
    const now = await legend(), full = [...bars, today(price)];
    const { bars: held } = minutes();
    const all = tf ? aggregate(full, tf) : [...held.slice(0, -1), { ...held.at(-1)!, high: Math.max(held.at(-1)!.high, price), close: price }];
    const dayOf = () => (tf ? (all as Bar[]).map((b) => b.time) : all.map(() => DAY));
    for (const [i, one] of set.entries()) {
      if (barsOf(one, tf) === null && ["sma", "ema"].includes(one.kind)) continue;
      const right = linesOf(one, all, tf, tf === "D" ? null : { days: full, dayOf }).filter(({ as }) => as !== "columns").map(({ values }) => values.at(-1)), got = await legendEnds(one, tf);
      const fits = right.every((r, j) => r == null ? !got[j] : Math.abs(got[j]! - r) <= 0.0501 + 0 * j);
      console.log(fits ? "ok " : "BAD", tf || "5", labelOf(one, tf), "was", was[i]!.join("/"), "now", got.join("/"), "right", right.map((r) => r?.toFixed(4)).join("/"));
    }
    if (n === 0 && tf === "D") console.log(now);
  }
});
