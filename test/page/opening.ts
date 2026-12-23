// A made-up opening played through the rows that move with their trades: every price that a row shows is held against the
// trades that count, and at five moments of rest every row in view against the last one.
//   node --import ./test/own-data.ts test/page/opening.ts [SEED]
import { setTimeout as wait } from "node:timers/promises";
import type { WebSocketRoute } from "playwright-core";
import { openBrowser } from "../../scripts/browser.ts";
import { closedAt, isSession, sessionBefore } from "../../src/shared/calendar.ts";
import { message } from "../trades.ts";
import { openDesk, STOCKS } from "./desk.ts";

let seed = Number(process.argv[2] ?? 1);
const random = () => { seed = (seed * 48271) % 2147483647; return seed / 2147483647; };
const pick = <T>(list: readonly T[]) => list[Math.floor(random() * list.length)]!;
const stocks = [...STOCKS];
while (stocks.length < 80) stocks.push({ symbol: "TST" + String.fromCharCode(65 + Math.floor(stocks.length / 26), 65 + stocks.length % 26), name: "Test Industries", exchange: "NYSE" });

let day = new Date().toISOString().slice(0, 10);
while (!isSession(day)) day = new Date(Date.parse(day) + 86_400_000).toISOString().slice(0, 10);
const OPENING = Date.parse(`${day}T14:30:00Z`), START = OPENING - 25_000; // winter time
if (closedAt(day) < OPENING) throw new Error("no such day");

const desk = await openDesk(stocks.slice(STOCKS.length), { files: true });
const page = await openBrowser(1440, 1700), { tab } = page;
/** Real trades of one stock in their order. `sent`: the last one that reached the page. */
interface Stock { symbol: string; before: number; price: number; used: Set<string>; trades: { price: number; at: number; made: number }[]; sent: number; }
const market = new Map<string, Stock>();
for (const { symbol } of stocks) {
  const { bars } = await (await fetch(`${desk.site}api/history/${symbol}`)).json() as { bars: { close: number }[] }, before = bars.at(-1)!.close;
  // Rather dear, so that no price comes twice.
  market.set(symbol, { symbol, before, price: before, used: new Set([before.toFixed(2)]), trades: [], sent: -1 });
}

/** All that went to the page, to say where a price came from. */
const told: [number, string, number, "real" | "late" | "odd"][] = [];
/** Which stock was open from when on. */
const steps: [number, string][] = [];
let ahead = 0, isRunning = false, socket: WebSocketRoute | null = null, connections = 0;
const now = () => Date.now() + ahead, names = new Set<string>(), count = { trades: 0, sent: 0, odd: 0, late: 0, answers: 0, most: 0 };
// Yahoo dates the trades of the first 15 seconds or so with the opening second, and all others by whole seconds.
const stampOf = (at: number) => (at < OPENING + 15_000 ? OPENING : Math.floor(at / 1000) * 1000);
const say = (s: Stock, price: number, at: number) => socket?.send(message({ name: s.symbol, price, change: price - s.before, at, hours: 1 }));
function trade(s: Stock, factor = 1 + (random() - 0.5) * 0.02) {
  let price = Number((s.price * factor).toFixed(2));
  while (s.used.has(price.toFixed(2))) price = Number((price + 0.01).toFixed(2));
  s.used.add(price.toFixed(2));
  s.price = price;
  const at = stampOf(now()), last = s.trades.at(-1);
  s.trades.push({ price, at, made: now() });
  count.trades++;
  const mayBeLate = last && last.at < at && random() < 0.1;
  if (!socket || !names.has(s.symbol)) return;
  say(s, price, at);
  told.push([now(), s.symbol, price, "real"]);
  s.sent = s.trades.length - 1;
  count.sent++;
  // One from before that comes after it: a price of its own, that no row may show.
  if (mayBeLate) { const old = Number((price * 1.013).toFixed(2)); say(s, old, last.at - 1000); told.push([now(), s.symbol, old, "late"]); count.late++; }
}
const active = () => [...market.values()].filter(({ symbol }) => names.has(symbol));
function odd() { const s = pick(active()); if (s?.trades.length) { const off = Number((s.price * pick([1.3, 0.7])).toFixed(2)); say(s, off, stampOf(now())); told.push([now(), s.symbol, off, "odd"]); count.odd++; } }
let owed = 0, last = Date.now();
const ticker = setInterval(() => {
  const since = now() - OPENING, passed = Date.now() - last;
  last = Date.now();
  if (!isRunning || since < 0) return;
  owed += (passed / 1000) * (since < 5000 ? 200 : since < 15_000 ? 80 : 40);
  for (; owed >= 1; owed--) trade(pick(random() < 0.8 && names.size ? active() : [...market.values()]));
  if (random() < passed / Number(process.env.ODD_EVERY ?? 3000)) odd();
}, 20);

// The server's answers are up to 19 seconds old, as its rows are kept so long.
const lags: number[] = [];
const quoteOf = (s: Stock, until: number) => {
  const known = s.trades.filter(({ made }) => made <= until), latest = known.at(-1);
  if (!latest) return null;
  const all = known.map(({ price }) => price);
  return { price: latest.price, change: 100 * (latest.price / s.before - 1), at: latest.at, soFar: { high: Math.max(...all), low: Math.min(...all), volume: 1000 * all.length } };
};
await tab.addInitScript((start) => { const real = Date.now.bind(Date), by = start - real(); Object.assign(window, { by }); Date.now = () => real() + by; }, START);
await tab.route("**/api/live", (route) => {
  const { symbols, open } = route.request().postDataJSON() as { symbols: string[]; open: string | null }, lag = open ? 4500 * random() : 19_000 * random();
  count.answers++;
  if (now() < OPENING) return route.fulfill({ json: { phase: "closed", quotes: {}, today: null } });
  if (!open) lags.push(lag);
  const quotes = Object.fromEntries([...symbols, ...(open ? [open] : [])].flatMap((name) => { const s = market.get(name), quote = s && quoteOf(s, now() - lag); return quote ? [[name, quote]] : []; }));
  const quote = open ? quotes[open] : null;
  const today = quote && { symbol: open, bar: { time: day, open: market.get(open!)!.trades[0]!.price, high: quote.soFar.high, low: quote.soFar.low, close: quote.price, volume: quote.soFar.volume, partial: true }, previousClose: market.get(open!)!.before, at: quote.at };
  return route.fulfill({ json: { phase: "open", quotes, today: today ?? null } });
});
await tab.route("**/api/intraday/**", (route) => route.abort());
await tab.routeWebSocket(/yahoo/, (route) => {
  socket = route;
  connections++;
  names.clear();
  route.onMessage((text) => {
    const { subscribe = [], unsubscribe = [] } = JSON.parse(String(text)) as { subscribe?: string[]; unsubscribe?: string[] };
    for (const name of unsubscribe) names.delete(name);
    for (const name of subscribe) names.add(name);
    count.most = Math.max(count.most, names.size);
  });
  route.onClose(() => { if (socket === route) { socket = null; names.clear(); } });
});

await page.open(`${desk.site}#${stocks[0]!.symbol}`);
ahead = await tab.evaluate(() => (window as unknown as { by: number }).by);
await tab.waitForSelector("#tablewrap tr[data-symbol]");
await tab.addStyleTag({ content: "#bottom { height: 1130px !important; flex: none !important; }" });
/** Writes down each price that a row shows, with the change beside it. */
await tab.evaluate(() => {
  const head = [...document.querySelectorAll("#tablewrap thead th")].map((th) => (th as HTMLElement).innerText.trim());
  const log: [number, string, string, string][] = [], shown = new Map<string, string>(), at = head.findIndex((t) => /^Price/i.test(t)), changeAt = head.findIndex((t) => /^(Change|Chg)/i.test(t));
  Object.assign(window, { log, head });
  const read = () => {
    for (const row of document.querySelectorAll<HTMLTableRowElement>("#tablewrap tr[data-symbol]")) {
      const price = row.cells[at]!.textContent!, name = row.dataset.symbol!;
      if (shown.get(name) !== price) { shown.set(name, price); log.push([Date.now(), name, price, row.cells[changeAt]?.textContent ?? ""]); }
    }
  };
  new MutationObserver(read).observe(document.querySelector("#tablewrap")!, { subtree: true, childList: true, characterData: true });
  read();
});
console.log("columns", await tab.evaluate(() => (window as unknown as { head: string[] }).head.join("|")));

const number = (text: string) => Number(text.replace(/[^\d.-]/g, "").replace(/^-$/, "NaN"));
const failed: string[] = [];
const until = (seconds: number) => wait(Math.max(0, OPENING + 1000 * seconds - now()));
/** Nothing trades for a moment; then each row in view has the last trade that reached the page, or a newer one from the server. */
async function rest(what: string) {
  isRunning = false;
  await wait(2500);
  const rows = await tab.evaluate(() => {
    const box = document.querySelector("#tablewrap")!.getBoundingClientRect(), head = (window as unknown as { head: string[] }).head;
    return [...document.querySelectorAll<HTMLTableRowElement>("#tablewrap tr[data-symbol]")].filter((r) => r.getBoundingClientRect().bottom > box.top + 25 && r.getBoundingClientRect().top < box.bottom).map((r) => [r.dataset.symbol!, r.cells[head.findIndex((t) => /^Price/i.test(t))]!.textContent!, r.cells[head.findIndex((t) => /^(Change|Chg)/i.test(t))]?.textContent ?? ""]);
  });
  let right = 0, behind = 0, still = 0;
  for (const [name, price, change] of rows as [string, string, string][]) {
    const s = market.get(name);
    if (!s) continue;
    const i = s.trades.findIndex((t) => t.price === number(price)), off = Math.abs(number(change) - 100 * (number(price) / s.before - 1));
    if (s.sent < 0 && i < 0) { still++; continue; }
    if (i < s.sent) failed.push(`${what}: ${name} shows trade ${i} of ${s.trades.length}, and ${s.sent} was sent: ${told.filter(([, n]) => n === name).slice(-4).map(([t, , p, kind]) => `${((t - OPENING) / 1000).toFixed(2)} s ${kind} ${p} (open: ${steps.findLast(([from]) => from <= t)?.[1] ?? "?"})`).join(", ")}; it was open ${steps.flatMap(([t, n], i) => (n === name ? [`${((t - OPENING) / 1000).toFixed(2)} to ${(((steps[i + 1]?.[0] ?? now()) - OPENING) / 1000).toFixed(2)}`] : [])).join(", ") || "never"}`);
    else if (i < s.trades.length - 1) behind++;
    else right++;
    // Shown with one decimal.
    if (off > 0.051) failed.push(`${what}: ${name}'s change is off by ${off.toFixed(2)}`);
  }
  // The chart of the open stock: today's bar, at the same trade, within the day's own high and low.
  const [open, legend] = await tab.evaluate(() => [location.hash.slice(1).split("@")[0]!, document.querySelector("#legend")!.textContent!]), mine = market.get(open!)!, said = /^(\S+)\s+O\s(\S+)\s+H\s(\S+)\s+L\s(\S+)\s+C\s(\S+)/.exec(legend!.trim());
  if (!said) failed.push(`${what}: the line over the chart says ${legend}`);
  else {
    const [o, h, l, c] = said.slice(2).map(number) as [number, number, number, number], i = mine.trades.findIndex((t) => t.price === c), known = mine.trades.map((t) => t.price);
    if (said[1] !== day || i < mine.sent || h < c || l > c || h > Math.max(...known) || l < Math.min(...known)) failed.push(`${what}: the chart of ${open} ends at trade ${i}, ${mine.sent} was sent: ${legend}`);
    if (o !== known[0]) console.log(`${what}: the opening price of ${open} is ${said[2]}, and really ${known[0]}`);
  }
  console.log(`${what}: ${rows.length} rows in view, ${right} at the market's very last trade, ${behind} at an older one as none newer came, ${still} without a trade yet; ${names.size} followed`);
  last = Date.now();
  isRunning = true;
}

isRunning = true;
await until(8);
if (process.env.STEPS) {
  // Only quick steps, down the table and up again, and a rest after each round.
  for (let round = 0; round < Number(process.env.STEPS); round++) {
    for (let i = 0; i < 12; i++) {
      await tab.keyboard.press(round % 2 ? "ArrowUp" : "ArrowDown");
      steps.push([now(), await tab.evaluate(() => location.hash.slice(1))]);
      await wait(150);
    }
    await rest(`round ${round + 1}`);
  }
  console.log(failed.length ? `${failed.length} FAULTS\n${failed.join("\n")}` : "No fault");
  process.exit(failed.length ? 1 : 0);
}
await rest("in the first seconds");
const gap = market.get(stocks[20]!.symbol)!, jump = market.get(stocks[21]!.symbol)!;
trade(gap, 1.15); trade(gap); trade(gap);
await until(22);
await rest("after the opening second is over");
trade(jump, 1.08); trade(jump, 1.001);
await until(30);
if (gap.trades.at(-1)!.price < gap.before * 1.05) console.log("the gap has gone again");
console.log("the connection is cut");
await (socket as WebSocketRoute | null)?.close();
socket = null;
names.clear();
await until(38);
await rest("eight seconds after the cut");
await tab.evaluate(() => { document.querySelector("#tablewrap")!.scrollTop = 1e6; });
await until(46);
await rest("scrolled to the end");
await tab.evaluate(() => { document.querySelector("#tablewrap")!.scrollTop = 0; });
await until(52);
const past = [now(), 0];
let pastDay = day;
for (let i = 0; i < 40; i++) pastDay = sessionBefore(pastDay);
const hash = await tab.evaluate(() => location.hash);
await tab.evaluate((to) => { location.hash = to; }, `${hash}@${pastDay}`);
await tab.waitForFunction(() => !document.querySelector<HTMLElement>("#past")!.hidden);
await wait(6000);
const onPast = await tab.evaluate(() => [document.querySelector("#today")!.textContent, document.querySelector("#past")!.textContent]);
console.log("a past day:", JSON.stringify(onPast));
const pastRows = await tab.evaluate(() => [...document.querySelectorAll<HTMLTableRowElement>("#tablewrap tr[data-symbol]")].map((r) => [r.dataset.symbol!, r.cells[(window as unknown as { head: string[] }).head.findIndex((t) => /^Price/i.test(t))]!.textContent!]));
const wrongPast: string[] = [];
for (const [name, price] of pastRows) {
  const { bars } = await (await fetch(`${desk.site}api/history/${name}`)).json() as { bars: { time: string; close: number }[] }, was = bars.find((b) => b.time === pastDay)?.close;
  if (was?.toFixed(2) !== number(price!).toFixed(2)) wrongPast.push(`on the past day ${name} shows ${price}, and closed at ${was}`);
}
console.log(`on the past day ${pastRows.length} rows, ${wrongPast.length} without that day's close`);
failed.push(...wrongPast);
await tab.evaluate((to) => { location.hash = to; }, hash);
await wait(1500);
past[1] = now() + 1000;
await until(72);
await rest("back from the past day");
await tab.evaluate(() => {
  const lines: [number, string, string][] = [];
  Object.assign(window, { lines });
  new MutationObserver(() => { const text = document.querySelector("#legend")!.textContent!; if (text !== lines.at(-1)?.[2]) lines.push([Date.now(), location.hash.slice(1), text]); }).observe(document.querySelector("#legend")!, { subtree: true, childList: true, characterData: true });
});
for (let i = 0; i < 12; i++) { await tab.keyboard.press("ArrowDown"); await wait(i < 6 ? 150 : 700); }
await until(84);
await rest("after twelve quick steps");
clearInterval(ticker);
const lines = await tab.evaluate(() => (window as unknown as { lines: [number, string, string][] }).lines), firsts = new Map<string, string>();
let unknown = 0;
for (const [, name, text] of lines) {
  const said = /^(\S+)\s+O\s(\S+)\s+H\s(\S+)\s+L\s(\S+)\s+C\s(\S+)/.exec(text.trim()), s = market.get(name);
  if (!said || !s) continue;
  if (!firsts.has(name)) firsts.set(name, said[1]!);
  if (said[1] !== day) continue;
  if (!/\d/.test(said[2]!)) unknown++;
  else if (number(said[2]!) !== s.trades[0]!.price) failed.push(`${name}'s opening price is said to be ${said[2]}, and was ${s.trades[0]!.price}`);
  if (!s.trades.some((t) => t.price === number(said[5]!))) failed.push(`${name}'s chart ends at ${said[5]}, which never counted`);
}
console.log(`stepped through ${firsts.size} stocks: the first drawing ends on today for ${[...firsts.values()].filter((d) => d === day).length}; ${lines.length} drawings, ${unknown} with an unknown opening price`);

// Each price shown, in its order.
const log = await tab.evaluate(() => (window as unknown as { log: [number, string, string, string][] }).log), seen = new Map<string, number>();
let shown = 0, backwards = 0, strange = 0, twice = 0;
for (const [at, name, text] of log) {
  const s = market.get(name), price = number(text);
  if (!s || !text || (at >= past[0]! && at <= past[1]!) || price === s.before) continue;
  const i = s.trades.findIndex((t) => t.price === price), had = seen.get(name) ?? -1;
  shown++;
  const when = ((at - OPENING) / 1000).toFixed(1);
  if (i < 0) { strange++; 
    // Two in a row that say about the same count, as after a real jump.
    const mine = told.filter(([t, n]) => n === name && t <= at + 50), i = mine.findLastIndex(([, , p]) => p === price), [one, other] = [mine[i - 1], mine[i]];
    if (one?.[3] === "odd" && other?.[3] === "odd" && Math.abs(one[2] / other[2] - 1) <= 0.01) { twice++; continue; }
    failed.push(`${when} s: ${name} shows ${text}, which never counted; before it: ${mine.slice(Math.max(0, i - 3), i + 2).map(([t, , p, what]) => `${((t - OPENING) / 1000).toFixed(1)} s ${what} ${p}`).join(", ")}`);
  }
  else if (i < had) { backwards++; failed.push(`${when} s: ${name} goes back from trade ${had} to ${i}, ${((s.trades[had]!.made - s.trades[i]!.made) / 1000).toFixed(1)} s older, dated ${s.trades[had]!.at === s.trades[i]!.at ? "the same" : "before"}`); }
  if (i >= 0) seen.set(name, i);
}
console.log(count, `connections ${connections}`, `prices shown ${shown}, never real ${strange}, of them two odd ones alike in a row ${twice}, gone back ${backwards}`, "page errors", page.errors.length, page.errors[0] ?? "");
console.log(failed.length ? `${failed.length} FAULTS\n${failed.slice(0, 60).join("\n")}` : "No fault");
await page.close();
desk.close();
process.exit(failed.length ? 1 : 0);
