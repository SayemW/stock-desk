// All kinds on the real page against numbers from elsewhere (test/indicator-numbers.json). Copied to test/page/ to run, MODE = days | past | weeks | months | minutes | reload.
import { readFileSync } from "node:fs";
import { isSession } from "../../src/shared/calendar.ts";
import { added, KIND_NAMES, kindOf, loadMore } from "../../src/shared/indicators.ts";
import { keptForm, type Indicator } from "../../src/shared/lines.ts";
import { moreLines } from "../../src/shared/more-indicators.ts";
import { MORE_KINDS, type MoreName } from "../../src/shared/more-kinds.ts";
import { openBrowser } from "../../scripts/browser.ts";
import { openDesk, STOCKS } from "./desk.ts";
const mode = process.env["MODE"]!, made = JSON.parse(readFileSync("test/indicator-numbers.json", "utf8"));
type B = { time: string; open: number; high: number; low: number; close: number; volume: number };
const BARS: B[] = made.bars.map(([open, high, low, close, volume]: number[]) => ({ time: "", open, high, low, close, volume }));
const iso = (t: number) => new Date(t).toISOString().slice(0, 10), DAY = 86_400_000;
const sessions: string[] = []; for (let t = Date.now() - DAY; sessions.length < 3600; t -= DAY) if (isSession(iso(t))) sessions.unshift(iso(t));
const monday = (d: string) => { const x = new Date(`${d}T00:00:00Z`); x.setUTCDate(x.getUTCDate() - ((x.getUTCDay() + 6) % 7)); return iso(+x); };
/** Days that make these bars, one for each week or month. */
function daysFor(bars: B[], key: (d: string) => string): B[] {
  const groups = [...Map.groupBy(sessions, key).values()].slice(-bars.length);
  return groups.flatMap((days, i) => { const b = bars[i]!, n = days.length, mid = Number(((b.high + b.low) / 2).toFixed(2)), each = Math.floor(b.volume / n);
    return days.map((time, j) => ({ time, open: j ? mid : b.open, high: j === 0 ? b.high : j === n - 1 ? Math.max(mid, b.close) : mid, low: j === n - 1 ? b.low : j ? mid : Math.min(b.open, mid), close: j === n - 1 ? b.close : mid, volume: j ? each : b.volume - each * (n - 1) })); });
}
const ends = mode === "reload" ? [159] : [156, 157, 158, 159];
const minuteTimes = BARS.map((_, i) => { const day = sessions.slice(-3)[Math.floor(i / 78)]!; return { time: day, at: Date.parse(`${day}T14:30:00Z`) / 1000 + (i % 78) * 300 }; });
const histories = new Map<string, B[]>(), minutes = new Map<string, B[]>(), symbolOf = new Map<number, string>();
for (const [k, end] of ends.entries()) {
  const symbol = STOCKS[mode === "past" ? 0 : k]!.symbol, cut = BARS.slice(0, end + 1); symbolOf.set(end, symbol);
  const wild = Array.from({ length: 12 }, (_, i) => ({ ...BARS[10 + i]!, high: 90 + i, close: 60 + i }));
  const daily = (bars: B[]) => bars.map((b, i) => ({ ...b, time: sessions.at(i - bars.length)! }));
  histories.set(symbol, mode === "weeks" ? daysFor(cut, monday) : mode === "months" ? daysFor(cut, (d) => d.slice(0, 7)) : mode === "past" ? daily([...BARS, ...wild]) : daily(cut));
  minutes.set(symbol, cut.map((b, i) => ({ ...b, ...minuteTimes[i]! })));
}
const kinds = KIND_NAMES.filter((k) => Object.hasOwn(MORE_KINDS, k)), strips = kinds.filter((k) => kindOf(k)!.pane), over = kinds.filter((k) => !kindOf(k)!.pane);
const groups = Array.from({ length: Math.ceil(strips.length / 3) }, (_, i) => [...over.slice(i * 5, i * 5 + 5), ...strips.slice(i * 3, i * 3 + 3)].reduce<Indicator[]>((l, k) => added(l, k), []));
await loadMore(groups.flat());
const FADED = new Set(["keltner", "pmo", "sar", "vidya", "mcginley", "superSmoother", "schaff", "klinger", "laguerre"]);
const reference = new Map<string, Map<number, [number, number]>>();
for (const source of ["talib", "other", "pandas"]) for (const [key, [from, ...v]] of Object.entries(made[source] as Record<string, number[]>)) {
  const span = Math.max(...v) - Math.min(...v), kind = key.split(".")[0]!, shift = kind === "obv" ? made.bars[0][4] : 0;
  reference.set(key, new Map(v.map((x, i) => [from! + 4 * i, [x - shift, (FADED.has(kind) ? 1e-4 : 3e-6) * span]])));
}
const adx = moreLines("adx", BARS as never, [14])[0]!.values; reference.set("adxr", new Map(ends.map((e) => [e, [(adx[e]! + adx[e - 13]!) / 2, 1e-9]])));
if (mode === "minutes") reference.set("vwap", new Map(ends.map((e) => { const day = BARS.slice(156, e + 1), v = day.reduce((s, b) => s + b.volume, 0); return [e, [day.reduce((s, b) => s + ((b.high + b.low + b.close) / 3) * b.volume, 0) / v, 1e-9]]; })));
const desk = await openDesk([]), page = await openBrowser(1440, 1000), tab = page.tab; tab.setDefaultTimeout(8000);
await tab.route("**/api/history/**", async (route) => { const s = new URL(route.request().url()).pathname.split("/").at(-1)!, asked = new URL(route.request().url()).searchParams, until = [...asked.values()].find((v) => /^\d{4}-\d\d-\d\d$/.test(v)), bars = histories.get(s)?.filter((b) => !until || b.time <= until); if (!bars) return route.continue(); await route.fulfill({ json: { symbol: s, bars, splits: [], dividends: [], firstTradeDate: "2001-02-05", fetchedAt: new Date().toISOString() } }); });
await tab.route("**/api/intraday/**", (route) => { const s = new URL(route.request().url()).pathname.split("/").at(-1)!; return route.fulfill({ json: { symbol: s, every: 5, previousClose: 20, bars: minutes.get(s) ?? [], fetchedAt: new Date().toISOString() } }); });
const said = () => tab.locator("#legend .indicator").evaluateAll((all) => all.map((e) => e.textContent!));
const choose = (list: Indicator[]) => tab.evaluate((text) => { localStorage.setItem("chart-lines", text); window.dispatchEvent(new StorageEvent("storage", { key: "chart-lines", newValue: text })); }, JSON.stringify(keptForm(list)));
const parse = (s: string): [number, number] => { const m = /^(-?)([\d,]+)(?:\.(\d+))?([KMBT]?)$/.exec(s); if (!m) return [NaN, 0]; const by = { "": 1, K: 1e3, M: 1e6, B: 1e9, T: 1e12 }[m[4]!]!; return [Number(`${m[1]}${m[2]!.replaceAll(",", "")}.${m[3] ?? 0}`) * by, by * 10 ** -(m[3]?.length ?? 0)]; };
let ours = 0, held = 0, dash = 0; const wrong: string[] = [], seen = new Set<string>();
for (const end of ends) {
  const symbol = symbolOf.get(end)!, day = mode === "past" ? `@${histories.get(symbol)![end]!.time}` : "";
  if (page.tab.url() === "about:blank") { await page.open(`${desk.site}#${symbol}`); await tab.waitForSelector("#chartside:not(.waiting) #legend .indicator", { state: "attached" }); if (day) await tab.evaluate((h) => { location.hash = h; }, `${symbol}${day}`); } else await tab.evaluate((h) => { location.hash = h; }, `${symbol}${day}`);
  if (process.env["LOOK"]) { await tab.waitForTimeout(4000); console.log(tab.url().replace(/.*#/, "#"), await tab.locator("#title").textContent(), "|", (await tab.locator("#legend").textContent())!.slice(0, 150), await tab.locator("#chartside").getAttribute("class")); await tab.screenshot({ path: `/tmp/${mode}.png` }); }
  if (mode !== "past") await tab.waitForFunction((s) => document.querySelector("#title")?.textContent?.startsWith(`${s} `) && document.querySelector("#chartside:not(.waiting) #legend span"), symbol);
  if (mode === "weeks" || mode === "months") await tab.locator(`#timeframes [data-t="${mode === "weeks" ? "W" : "M"}"]`).click();
  if (mode === "minutes" && end === ends[0]) { await tab.locator("#minutes-button").click(); await tab.locator('#timeframes [data-t="5"]').click(); await tab.waitForSelector("#chartside.within"); }
  if (mode === "past") await tab.waitForFunction((d) => document.querySelector("#legend")?.textContent?.startsWith(d), day.slice(1));
  await tab.waitForTimeout(400);
  const close = BARS[end]!.close.toFixed(2);
  if (!(await tab.locator("#legend").textContent())!.includes(`C\u00a0${close}`)) { wrong.push(`${mode} ${end}: legend ${(await tab.locator("#legend").textContent())!.slice(0, 120)}, close ${close}`); continue; }
  for (const group of groups) {
    await choose(group);
    if (mode === "reload") { await tab.reload(); await tab.waitForSelector("#chartside:not(.waiting) #legend .indicator", { state: "attached" }); }
    const shown = group.filter((i) => mode === "minutes" || i.kind !== "vwap");
    let got: string[] = [];
    for (const stop = Date.now() + 5000; Date.now() < stop; await tab.waitForTimeout(25)) { got = await said(); if (got.length === shown.length && shown.every((one, i) => got[i]!.startsWith(`${kindOf(one.kind)!.short} `) || got[i] === kindOf(one.kind)!.short)) break; }
    await tab.waitForTimeout(40); got = await said();
    for (const [n, one] of shown.entries()) {
      const all = moreLines(one.kind as MoreName, BARS.slice(0, end + 1) as never, MORE_KINDS[one.kind as MoreName].inputs.map((i) => i.start), minuteTimes.map((m) => m.time)), lines = all.some((l) => l.as !== "columns") ? all.filter((l) => l.as !== "columns") : all;
      const values = (got[n] ?? "").split("  ").at(-1)!.split(" / ");
      if (values.length !== lines.length) { wrong.push(`${mode} ${end} ${one.kind}: "${got[n]}"`); continue; }
      lines.forEach((line, i) => {
        const key = line.name ? `${one.kind}.${line.name}` : one.kind, ref = reference.get(key)?.get(end), own = line.values[end];
        // Where the fixture has no number for this bar, the page's is held against our own, which the fixture holds elsewhere.
        const want: [number, number] = ref ?? [own ?? NaN, 1e-9]; if (ref) seen.add(one.kind);
        if (values[i] === "—") { dash++; wrong.push(`${mode} ${end} ${key}: —, not ${want[0]}`); return; }
        const [value, unit] = parse(values[i]!); if (ref) held++; else ours++;
        if (!(Math.abs(value - want[0]) <= unit * 0.501 + want[1])) wrong.push(`${mode} ${end} ${key}: ${values[i]}, not ${want[0]}`);
      });
    }
  }
}
console.log(`${mode}: ${held} values held against elsewhere and ${ours} against moreLines, ${seen.size} of ${kinds.length} kinds; not: ${kinds.filter((k) => !seen.has(k)).join(" ")}; wrong ${wrong.length}\n${wrong.slice(0, 25).join("\n")}\nerrors ${page.errors.slice(0, 3).join("\n")}`);
await page.close(); desk.close(); process.exit(0);
