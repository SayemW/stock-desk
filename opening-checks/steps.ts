// Ten stocks down the list and back with real prices, without and with nine indicators: how soon the next stock is there, and whether each strip keeps its height.
// node opening-checks/steps.ts, or with "none" or "nine" for one of the two
import { setTimeout as wait } from "node:timers/promises";
import { openBrowser } from "../scripts/browser.ts";
import { loadMore, usual } from "../src/shared/indicators.ts";
import { keptForm, type Indicator } from "../src/shared/lines.ts";

const site = process.env.SITE ?? "http://127.0.0.1:4725/", COLOURS = [0, 1, 2, 3, 4, 5, 8, 9, 1];
const named = ["sma", "rsi", "macd", "atr", "stochastic", "adx", "cci", "keltner", "supertrend"].map((kind, i) => ({ kind, values: [], color: COLOURS[i]! })) as unknown as Indicator[];
await loadMore(named);
const only = process.argv[2];
for (const isOn of only ? [only === "nine"] : [false, true]) {
  const page = await openBrowser(1440, 1300), { tab } = page;
  await tab.routeWebSocket(/yahoo/, (socket) => { socket.connectToServer(); });
  await tab.goto(`${site}#NVDA`);
  if (isOn) {
    await tab.evaluate((text) => localStorage.setItem("chart-lines", text), JSON.stringify(keptForm(named.map(({ kind, color }) => usual({ kind, color } as never)))));
    await tab.reload();
  }
  await tab.waitForSelector("#tablewrap tr[data-symbol]");
  await wait(4000);
  for (const key of ["ArrowDown", "ArrowUp"]) {
    const shown: number[] = [], worked: number[] = [], heights = new Set<string>();
    for (let i = 0; i < 10; i++) {
      const was = await tab.locator("#title").textContent(), before = await page.worked(), start = Date.now();
      await tab.keyboard.press(key);
      await tab.waitForFunction((s) => document.querySelector("#title")!.textContent !== s && document.querySelector("#chartside:not(.waiting) #legend span"), was, { polling: 10, timeout: 8000 });
      shown.push(Date.now() - start);
      await wait(500);
      worked.push(await page.worked() - before);
      heights.add(await tab.evaluate(() => [...document.querySelectorAll("#chart tr")].map((r) => Math.round(r.getBoundingClientRect().height)).filter(Boolean).join(",")));
    }
    const middle = (all: number[]) => all.sort((a, b) => a - b)[all.length >> 1]!;
    console.log(isOn ? "nine on" : "none on", key, "| shown after", middle(shown), "ms, longest", shown.at(-1), "| processor", middle(worked).toFixed(0), "ms | heights", [...heights].join(" / "));
  }
  await page.close();
}
