// A stock opened from the table: its chart ends on today from the first drawing, before the stock's own answer is there.
import assert from "node:assert/strict";
import { after, before, test } from "node:test";
import { closedAt, isSession, newYork } from "../../src/shared/calendar.ts";
import type { SymbolInfo } from "../../src/shared/types.ts";
import { openBrowser, type Page } from "../../scripts/browser.ts";
import { openDesk, STOCKS } from "./desk.ts";

const extra: SymbolInfo[] = Array.from({ length: 9 }, (_, i) => ({ symbol: `TST${"ABCDEFGHI"[i]}`, name: `Test ${i} Industries`, exchange: "NYSE" }));
const symbols = [...STOCKS, ...extra].map((s) => s.symbol);
/** The session after the last day of the made-up prices, an hour before its close. */
const DAY = (() => {
  for (let at = Date.now(); ; at += 86_400_000) { const day = new Date(at).toISOString().slice(0, 10); if (isSession(day)) return day; }
})();
const NOW = closedAt(DAY) - 60 * 60_000;
const closes = new Map<string, number>();
/** Today's prices are to the close before as 1.01, 1.03, 0.98 and 1.02 to 1. */
const dayOf = (symbol: string) => { const close = closes.get(symbol)!; return { price: close * 1.02, high: close * 1.03, low: close * 0.98, open: close * 1.01, volume: 4000 }; };
/** The stock's own answer waits until it's let go. */
const waiting: (() => void)[] = [];
let isHeld = true, isOver = false;
const letGo = () => { isHeld = false; for (const go of waiting.splice(0)) go(); };
let desk: Awaited<ReturnType<typeof openDesk>>, page: Page;
before(async () => {
  desk = await openDesk(extra, { files: true });
  for (const symbol of [...symbols, "^GSPC"]) closes.set(symbol, ((await (await fetch(`${desk.site}api/history/${encodeURIComponent(symbol)}`)).json()) as { bars: { close: number }[] }).bars.at(-1)!.close);
  page = await openBrowser(1440, 900);
  page.tab.setDefaultTimeout(20_000);
  await page.tab.clock.install({ time: NOW });
  await page.tab.route("**/api/live", async (route) => {
    const { open, symbols: asked } = route.request().postDataJSON() as { open: string | null; symbols: string[] };
    if (open && isHeld) await new Promise<void>((go) => { waiting.push(go); });
    const at = isOver ? closedAt(DAY) : NOW - 5000;
    const quotes = Object.fromEntries([...asked, ...(isOver && open ? [open] : [])].filter((s) => closes.has(s)).map((s) => { const { price, high, low, volume } = dayOf(s); return [s, { price, change: 2, at, ...(isOver ? { whole: { close: price, high, low, volume } } : { soFar: { high, low, volume } }) }]; }));
    const today = open && closes.has(open) ? (({ price: close, ...rest }) => ({ symbol: open, bar: { time: DAY, close, ...rest, ...(!isOver && { partial: true }) }, previousClose: closes.get(open), at }))(dayOf(open)) : null;
    await route.fulfill({ json: { phase: isOver ? "after" : "open", quotes, today } }).catch(() => {});
  });
  await page.open(`${desk.site}#${symbols[0]}`);
  await page.tab.waitForFunction(() => /Composite\s*\d/.test(document.querySelector("#ratings")?.textContent ?? ""));
  // The rows' first answer.
  await page.tab.waitForFunction((text) => document.querySelector("#legend")?.textContent?.startsWith(text), DAY);
});
after(async () => {
  letGo();
  await page?.close();
  desk?.close();
});

const legend = () => page.tab.locator("#legend").innerText().then((text) => text.replace(/\s+/g, " "));
const written = (x: number) => x.toFixed(x < 1 ? 4 : 2);

test("the first drawing of twenty stocks, one after the other, ends on today without an opening price", async () => {
  assert.equal(newYork(NOW).day, DAY);
  // What the line over the chart says at the moment a chart is no longer the one of the stock before.
  await page.tab.evaluate(() => {
    const found: string[] = [], side = document.querySelector("#chartside")!;
    let was = side.classList.contains("waiting");
    new MutationObserver(() => {
      const is = side.classList.contains("waiting");
      if (was && !is) found.push(`${location.hash.slice(1)} ${document.querySelector("#legend")!.textContent!.replace(/\s+/g, " ")}`);
      was = is;
    }).observe(side, { attributes: true, attributeFilter: ["class"] });
    Object.assign(window, { found });
  });
  for (const symbol of symbols.slice(1)) {
    await page.tab.keyboard.press("ArrowDown");
    await page.tab.waitForFunction((name) => (window as unknown as { found: string[] }).found.at(-1)?.startsWith(`${name} `), symbol);
  }
  const found = await page.tab.evaluate(() => (window as unknown as { found: string[] }).found);
  const { price, high, low } = dayOf(symbols.at(-1)!);
  assert.equal(found.length, 20);
  for (const text of found) assert.match(text, new RegExp(`^\\S+ ${DAY} O — H `));
  assert.ok(found.at(-1)!.includes(`O — H ${written(high)} L ${written(low)} C ${written(price)} +2.0`), found.at(-1));
  assert.deepEqual(page.errors, []);
});

const PICTURES = process.env.PICTURES;
test("in weeks, months and candles too, and the stock's own answer brings the opening price", async () => {
  for (const [frame, type] of [["D", "bars"], ["D", "candles"], ["W", "candles"], ["M", "bars"]] as const) {
    await page.tab.locator(`[data-t="${frame}"]`).click();
    await page.tab.locator("#type button").nth(["bars", "candles"].indexOf(type)).click();
    await page.tab.waitForFunction((day) => document.querySelector("#legend")!.textContent!.startsWith(day), DAY);
    if (PICTURES) await page.tab.screenshot({ path: `${PICTURES}/${frame}-${type}.png` });
    if (frame === "D") assert.match(await legend(), / O — H /);
  }
  await page.tab.locator('[data-t="D"]').click();
  await page.tab.locator("#type button").nth(1).click();
  letGo();
  const symbol = symbols.at(-1)!;
  for (const end = Date.now() + 10_000; (await legend()).includes("O —") && Date.now() < end;) await page.tab.clock.runFor(500);
  assert.ok((await legend()).startsWith(`${DAY} O ${written(dayOf(symbol).open)} H ${written(dayOf(symbol).high)} `), await legend());
  if (PICTURES) await page.tab.screenshot({ path: `${PICTURES}/known.png` });
  assert.deepEqual(page.errors, []);
});

test("once the day is over the rows and the open stock have its volume", async () => {
  const open = symbols.at(-1)!, other = symbols.at(-2)!;
  const place = await page.tab.locator("#tablewrap thead th").evaluateAll((all) => all.findIndex((th) => /Vol/.test(th.textContent!)));
  const cell = (symbol: string) => page.tab.locator(`#tablewrap tr[data-symbol="${symbol}"] > *`).nth(place).innerText();
  assert.match(await cell(other), /\d/);
  isOver = true;
  await page.tab.clock.fastForward(75 * 60_000);
  // 4,000 shares, against more than a million on average. The open stock's own row can follow a moment after the others.
  const next = /^[-−](99\.\d|100\.0)/;
  for (const symbol of [other, open]) {
    for (const end = Date.now() + 10_000; !next.test(await cell(symbol)) && Date.now() < end;) await page.tab.clock.runFor(5000);
    assert.match(await cell(symbol), next);
  }
  assert.ok(!(await legend()).includes("so far"), await legend());
  if (PICTURES) await page.tab.screenshot({ path: `${PICTURES}/over.png` });
  assert.deepEqual(page.errors, []);
});
