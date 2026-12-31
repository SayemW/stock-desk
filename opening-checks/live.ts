// A stock's chart while it trades, with real trades from Yahoo: every change of the line over the chart, every trade and every live answer.
// node opening-checks/live.ts OUT.jsonl NVDA D,W,5 20 "stochastic adx cci keltner supertrend"
import { appendFileSync, writeFileSync } from "node:fs";
import { setTimeout as wait } from "node:timers/promises";
import { openBrowser } from "../scripts/browser.ts";
import { loadMore, usual } from "../src/shared/indicators.ts";
import { keptForm, type Indicator } from "../src/shared/lines.ts";

const [, , out = "live.jsonl", symbol = "NVDA", frames = "D,W,5", each = "20", more = "stochastic adx cci keltner supertrend"] = process.argv;
const site = process.env.SITE ?? "http://127.0.0.1:4725/", COLOURS = [0, 1, 2, 3, 4, 5, 8, 9, 1, 2];
const named = ["sma", "rsi", "macd", "atr", ...more.split(" ").filter(Boolean)].map((kind, i) => ({ kind, values: [], color: COLOURS[i]! })) as unknown as Indicator[];
await loadMore(named);
const kinds = named.map(({ kind, color }) => usual({ kind, color } as never));
writeFileSync(out, "");
const put = (row: object) => appendFileSync(out, JSON.stringify(row) + "\n");
put({ k: "set", symbol, kinds, day: new Intl.DateTimeFormat("en-CA", { timeZone: "America/New_York" }).format() });
const page = await openBrowser(1440, 1300), { tab } = page;
// openBrowser closes Yahoo's stream; here it's what we want to see.
await tab.routeWebSocket(/yahoo/, (socket) => { socket.connectToServer(); });
await tab.addInitScript(() => {
  const log: object[] = (window as never as { LOG: object[] }).LOG = [];
  addEventListener("message", ({ data }) => { if (typeof data !== "string") log.push({ k: "trade", t: Date.now(), n: data.name, p: data.price, at: data.at }); }, true);
  let was = "";
  const read = () => {
    const legend = document.querySelector<HTMLElement>("#legend"), x = legend?.innerText.replace(/\s+/g, " ").trim() ?? "";
    if (!legend || x === was) return;
    was = x;
    const tf = document.querySelector<HTMLElement>('#timeframes [aria-pressed="true"]')?.dataset.t;
    log.push({ k: "legend", t: Date.now(), tf, x, parts: [...legend.querySelectorAll<HTMLElement>(".indicator")].map((e) => e.innerText.replace(/\s+/g, " ").trim()) });
  };
  const go = () => { new MutationObserver(read).observe(document.body, { subtree: true, childList: true, characterData: true }); read(); };
  if (document.body) go(); else addEventListener("DOMContentLoaded", go);
});
tab.on("response", (answer) => { if (answer.url().endsWith("api/live")) void answer.json().then(({ phase, today }) => put({ k: "answer", t: Date.now(), phase, today }), () => {}); });
await tab.goto(site);
await tab.evaluate((text) => localStorage.setItem("chart-lines", text), JSON.stringify(keptForm(kinds)));
await tab.goto(`${site}#${symbol}`);
await tab.reload();
await tab.waitForSelector("#tablewrap tr[data-symbol]");
await tab.waitForSelector("#chartside:not(.waiting) #legend .indicator", { state: "attached", timeout: 30_000 });
await wait(2000);
for (const f of frames.split(",")) {
  if (f === "5") await tab.locator("#minutes-button").click();
  await tab.locator(`#timeframes [data-t="${f}"]`).click();
  if (f === "5") await tab.waitForSelector("#chartside.within:not(.waiting) #legend span", { state: "attached", timeout: 30_000 });
  for (const end = Date.now() + Number(each) * 1000; Date.now() < end; await wait(400)) {
    for (const row of await tab.evaluate(() => (window as never as { LOG: object[] }).LOG.splice(0))) put({ ...row, f });
  }
  await tab.screenshot({ path: out.replace(/\.\w+$/, `-${f}.png`) });
}
for (const x of page.errors) put({ k: "error", x });
await page.close();
