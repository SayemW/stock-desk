// Every kind of line in the menu, drawn on the real page: the newest value it says is what comes from all the bars, in days and within the day: `npm run test:page`.
import assert from "node:assert/strict";
import { after, before, test } from "node:test";
import { added, KIND_NAMES, kindOf, linesOf, loadMore, type KindName } from "../../src/shared/indicators.ts";
import { keptForm, type Indicator } from "../../src/shared/lines.ts";
import type { Bar } from "../../src/shared/types.ts";
import { wordsOf } from "../../src/web/other-lines.ts";
import { openBrowser, type Page } from "../../scripts/browser.ts";
import { openDesk, STOCKS } from "./desk.ts";

const symbol = STOCKS[0]!.symbol, OF_FIVE = 78;
let desk: Awaited<ReturnType<typeof openDesk>>, page: Page, bars: Bar[] = [], minutes: (Bar & { at: number })[] = [];

/** As many together as fit: three strips, and five over the prices. */
const groups = (() => {
  const strips = KIND_NAMES.filter((kind) => kindOf(kind)!.pane), over = KIND_NAMES.filter((kind) => !kindOf(kind)!.pane);
  return Array.from({ length: Math.ceil(strips.length / 3) }, (_, i) => [...over.slice(i * 5, i * 5 + 5), ...strips.slice(i * 3, i * 3 + 3)]).map((kinds) => kinds.reduce<Indicator[]>((list, kind: KindName) => added(list, kind), []));
})();

before(async () => {
  desk = await openDesk([], { files: true });
  await loadMore(groups.flat());
  ({ bars } = (await (await fetch(`${desk.site}api/history/${symbol}`)).json()) as { bars: Bar[] });
  const day = bars.at(-1)!, first = Date.parse(`${day.time}T14:30:00Z`) / 1000;
  minutes = Array.from({ length: OF_FIVE }, (_, i) => {
    const close = day.close * (1 + Math.sin(i / 3) / 100), open = close * (1 + Math.cos(i) / 500);
    return { time: day.time, at: first + i * 300, open, high: Math.max(open, close) * 1.002, low: Math.min(open, close) * 0.997, close, volume: 1000 + 37 * i };
  });
  page = await openBrowser(1440, 1000);
  page.tab.setDefaultTimeout(8_000);
  await page.tab.route("**/api/intraday/**", (route) => route.fulfill({ json: { symbol, every: 5, previousClose: day.close, bars: minutes.map(({ time: _, ...bar }) => bar), fetchedAt: new Date().toISOString() } }));
  await page.open(`${desk.site}#${symbol}`);
  await page.tab.waitForFunction((s) => document.querySelector("#title")?.textContent?.startsWith(`${s} `) && document.querySelector("#chartside:not(.waiting) #legend span"), symbol);
});
after(async () => {
  await page?.close();
  desk?.close();
});

/** Another page of the same browser has chosen these. */
const choose = (list: Indicator[]) => page.tab.evaluate((text) => {
  localStorage.setItem("chart-lines", text);
  window.dispatchEvent(new StorageEvent("storage", { key: "chart-lines", newValue: text }));
}, JSON.stringify(keptForm(list)));
const said = () => page.tab.locator("#legend .indicator").allInnerTexts().then((all) => all.map((text) => text.replace(/\s+/g, " ").trim()));

async function areAll(words: (one: Indicator) => string) {
  for (const group of groups) {
    await choose(group);
    const wanted = group.map(words).filter(Boolean).map((text) => text.replace(/\s+/g, " ").trim());
    let found: string[] = [];
    for (const end = Date.now() + 4000; Date.now() < end; await page.tab.waitForTimeout(30)) if ((found = await said()).join() === wanted.join()) break;
    assert.deepEqual(found, wanted);
    assert.deepEqual(page.errors, []);
  }
}

test("there is a group for every kind", () => assert.deepEqual(groups.flat().map(({ kind }) => kind).sort(), [...KIND_NAMES].sort()));

test("each says its newest value in days", () => areAll((one) => wordsOf(one, linesOf(one, bars), bars.length - 1, "D")));

test("and in bars of five minutes", async () => {
  await page.tab.locator("#minutes-button").click();
  await page.tab.locator('#timeframes [data-t="5"]').click();
  await page.tab.waitForSelector("#chartside.within");
  await areAll((one) => wordsOf(one, linesOf(one, minutes, "", { days: bars, dayOf: () => minutes.map(({ time }) => time) }), minutes.length - 1, ""));
});
