// Judges what live.ts wrote, on the same day: how often the lines moved with the price, how often with no answer of the server near, and each value worked out anew from the bars.
// node opening-checks/judge.ts OUT.jsonl
import { readFileSync } from "node:fs";
import { linesOf, loadMore } from "../src/shared/indicators.ts";
import { aggregate } from "../src/shared/series.ts";
const rows = readFileSync(process.argv[2]!, "utf8").trim().split("\n").map((l) => JSON.parse(l)), site = (process.env.SITE ?? "http://127.0.0.1:4725/") + "api/";
const { symbol, kinds, day: today } = rows.find((r) => r.k === "set");
const get = async (p: string) => (await fetch(site + p)).json() as Promise<any>;
const days = (await get(`history/${symbol}`)).bars.filter((b: any) => b.time < today), within = (await get(`intraday/${symbol}?every=5`)).bars ?? [];
await loadMore(kinds);
const num = (x: string, n: string) => Number(new RegExp(`(?:^| )${n} ([\\d.,]+)`).exec(x)?.[1]?.replaceAll(",", "") ?? NaN);
const answers = rows.filter((r) => r.k === "answer" && r.today).map((r) => r.t);
for (const f of ["D", "W", "5"]) {
  const L = rows.filter((r) => r.k === "legend" && r.f === f && r.parts.length === kinds.length); let price = 0, both = 0, between = 0, values = 0, bad = 0, skipped = 0, prev: any; const worst: string[] = [];
  for (const r of L) {
    if (r.tf && r.tf !== f) { skipped++; continue; }
    const [O, H, Lo, C] = ["O", "H", "L", "C"].map((n) => num(r.x, n)) as number[];
    if (prev && (!r.tf || r.tf === f) && num(prev.x, "C") !== C) { price++; const m = r.parts.filter((p: string, i: number) => p !== prev.parts[i]).length; if (m) both++; if (m && !answers.some((t) => Math.abs(t - r.t) < 700)) between++; }
    prev = r;
    let all: any[];
    if (f === "5") {
      const m = /, (\d+):(\d+) ([AP])M/.exec(r.x)!, at = Date.parse(`${today}T00:00:00Z`) / 1000 + ((Number(m[1]) % 12) + (m[3] === "P" ? 12 : 0) + 5) * 3600 + Number(m[2]) * 60;
      all = [...within.filter((b: any) => b.at < at), { at, open: O, high: H, low: Lo, close: C, volume: 0 }];
    } else {
      if (f === "D" && !r.x.startsWith(today)) { skipped++; continue; }
      const bar = { time: today, open: O, high: H, low: Lo, close: C, volume: 0 };
      all = f === "D" ? [...days, bar] : aggregate([...days, bar], "W"); if (f === "W") Object.assign(all.at(-1), { open: O, high: H, low: Lo, close: C });
    }
    for (const [i, one] of kinds.entries()) {
      const want = linesOf(one, all, f === "5" ? "" : (f as never), { days: [...days], dayOf: () => all.map((b) => b.time ?? new Date(b.at * 1000).toISOString().slice(0, 10)) } as never).filter((l: any) => l.as !== "columns").map((l: any) => l.values.at(-1));
      const got = r.parts[i].replace(/^.*? [\d/]+ (?=[-−\d])/, "").replaceAll("−", "-").replaceAll(",", "").split(" / ").map(Number);
      got.forEach((g: number, j: number) => { values++; const w = want.length === got.length ? want[j] : want.find((x: number) => Math.abs(x - g) < 0.06) ?? want[j], text = r.parts[i], digits = (text.replaceAll(",", "").match(/\d+\.(\d+)/g) ?? [])[j]?.split(".")[1]?.length ?? 2, step = /CCI/.test(text) && f === "5" ? 2.5 : /RSI|Stoch|ADX|CCI|%R/.test(text) ? 0.11 : digits === 4 ? 0.0006 : 0.011; if (!(Math.abs(g - w) <= step + Math.abs(w) * 2e-4)) { bad++; if (worst.length < 6) worst.push(`${new Date(r.t).toISOString().slice(11, 19)} ${text} not ${want.map((x: number) => x?.toFixed(4))} (O ${O} H ${H} L ${Lo} C ${C})`); } });
    }
  }
  console.log(f, "legend changes", L.length, "| price changed", price, "| lines with it", both, "| of these with no answer near", between, "| values", values, "off", bad, "old day", skipped); for (const w of worst) console.log("   ", w);
}
console.log("trades", rows.filter((r) => r.k === "trade" && r.n === symbol).length, "answers", answers.length, "errors", rows.filter((r) => r.k === "error").length);
