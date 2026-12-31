// The same for the 102 further indicators, a part at a time: SHARD=0/4 to 3/4. Prints BAD for a wrong one, and DONE with the counts.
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

import { KIND_NAMES, KINDS, kindOf, loadMore, usual } from "../src/shared/indicators.ts";
import { wordsOf } from "../src/web/other-lines.ts";
const times = (by: number) => Number((last() * by).toFixed(2));
const PLACE = [0, 1, 2, 3, 4, 5, 8, 9];
const more = KIND_NAMES.filter((kind) => !Object.hasOwn(KINDS, kind)), over = more.filter((k) => !kindOf(k)!.pane), strip = more.filter((k) => kindOf(k)!.pane);
const SETS: Indicator[][] = [];
while (over.length || strip.length) SETS.push([...strip.splice(0, 3), ...over.splice(0, strip.length > 30 ? 2 : 5)].slice(0, 8).map((kind, i) => usual({ kind, color: PLACE[i]! })));
test("all further kinds go with a trade", async () => {
  await loadMore(SETS[0]!);
  const count: Record<string, number> = { right: 0, moved: 0, wrong: 0 }; let sec = 1;
  const still = new Set<string>(more);
  const [part, of] = process.env.SHARD!.split("/").map(Number) as [number, number]; console.log("SETS", SETS.length); for (const set of SETS.filter((_, i) => i % of === part)) { const begun = Date.now(); sec = 1; highest = 0; console.log("SET", set.map((o) => o.kind).join(" "));
    await page.tab.evaluate((text) => localStorage.setItem("chart-lines", text), JSON.stringify(keptForm(set)));
    await page.tab.locator('#timeframes [data-t="D"]').click();
    stream = undefined; await page.tab.reload(); await opened(first); await until(() => !!stream); await until(async () => (await legend()).startsWith(DAY));
    await until(() => page.tab.locator("#legend .indicator").count().then((n) => n >= set.length - 1));
    for (const tf of ["D", "W", ""] as const) {
      if (tf) await page.tab.locator(`#timeframes [data-t="${tf}"]`).click();
      else { await page.tab.locator("#minutes-button").click(); await page.tab.locator('#timeframes [data-t="5"]').click(); await until(() => page.tab.locator("#chartside.within").isVisible()); }
      await page.tab.clock.runFor(500);
      const parts = () => page.tab.locator("#legend .indicator").allInnerTexts().then((all) => all.map((t) => t.replace(/\s+/g, " ").trim()));
      const was = await parts(), price = times({ D: 1.012, W: 1.006, "": 1.017 }[tf]); sec += 5;
      stream!.send(message({ name: first, price, change: price - last(), at: NOW + 1000 * sec, hours: 1 }));
      await until(async () => (await legend()).includes(`C ${price.toFixed(2)}`), 50);
      const now = await parts(), text = await legend();
      const num = (name: string) => Number(new RegExp(`${name} ([\\d.]+)`).exec(text)![1]);
      const full = [...bars, { ...today(price), high: tf === "D" ? num("H") : Math.max(last(), price), low: last() }];
      // The day's high may be that of an earlier trade.
      full.at(-1)!.high = Math.max(full.at(-1)!.high, highest = Math.max(highest, price));
      const { bars: held } = minutes(), all = tf ? aggregate(full, tf) : [...held.slice(0, -1), { ...held.at(-1)!, high: Math.max(held.at(-1)!.high, price), close: price }];
      const dayOf = () => (tf ? (all as Bar[]).map((b) => b.time) : all.map((b) => new Date((b as unknown as { at: number }).at * 1000).toISOString().slice(0, 10)));
      const right = set.map((one) => wordsOf(one, linesOf(one, all, tf, tf === "D" ? null : { days: full, dayOf }), all.length - 1, tf).replace(/\s+/g, " ").trim()).filter(Boolean);
      for (const [i, want] of right.entries()) {
        if (now[i] === want) { count.right++; if (was[i] !== now[i]) { count.moved++; still.delete(set.find((o) => want.startsWith(labelOf(o, tf)))?.kind ?? ""); } }
        else { count.wrong++; console.log("BAD", tf || 5, "| was", was[i], "| now", now[i], "| right", want); }
      }
      if (tf === "") console.log("TIME", Date.now() - begun);
      if (right.length !== now.length) console.log("COUNT", tf || 5, now.length, right.length, now, right);
    }
  }
  for (const k of more) if (!SETS.filter((_, i) => i % of === part).flat().some((o) => o.kind === k)) still.delete(k);
  console.log("DONE", JSON.stringify(count), "never moved:", [...still].join(" "), "errors", page.errors.length);
});
let highest = 0;
