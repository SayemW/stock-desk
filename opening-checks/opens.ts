// The day's opening price as the chart says it, as the app's server has it, and as Yahoo's first minute has it.
// node opening-checks/opens.ts KO JPM CVX AAPL NVDA
import { setTimeout as wait } from "node:timers/promises";
import { openBrowser } from "../scripts/browser.ts";

const site = process.env.SITE ?? "http://127.0.0.1:4725/", symbols = process.argv.slice(2), page = await openBrowser(1440, 1000);
for (const symbol of symbols.length ? symbols : ["KO", "JPM", "CVX", "AAPL", "NVDA"]) {
  await page.tab.goto(`${site}#${symbol}`);
  await page.tab.waitForFunction((s) => document.querySelector("#title")?.textContent?.startsWith(`${s} `) && document.querySelector("#chartside:not(.waiting) #legend span"), symbol, { timeout: 30_000 });
  await wait(2500);
  const chart = (await page.tab.locator("#legend").innerText()).replace(/\s+/g, " ").slice(0, 60);
  const live = await fetch(`${site}api/live`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ symbols: [symbol], open: symbol }) }).then((r) => r.json()) as { today?: { bar: { open: number | null } } };
  const minute = await fetch(`https://query1.finance.yahoo.com/v8/finance/chart/${symbol}?range=1d&interval=1m`, { headers: { "user-agent": "Mozilla/5.0" } }).then((r) => r.json()).then((all: any) => all.chart.result[0].indicators.quote[0].open.find((o: number | null) => o != null), () => null);
  console.log(new Date().toISOString().slice(11, 19), symbol, "| chart:", chart, "| server:", live.today?.bar.open ?? "none", "| first minute:", minute?.toFixed(2) ?? "none");
}
await page.close();
