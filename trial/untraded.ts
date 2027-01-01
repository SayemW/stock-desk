// What Yahoo says tonight of the stocks whose last trade is older than the newest day. Counts and symbols, never a price.
import { allSymbols } from "../src/server/symbols.ts";
import { bulk } from "../src/server/yahoo.ts";
import { newYork } from "../src/shared/calendar.ts";
import { sparkUrl, yahooName, type SparkAnswer } from "../src/shared/spark.ts";
import { isSame, parseChart } from "../src/shared/yahoo-chart.ts";
const DAY = process.argv[2]!, all = (await allSymbols()).map((s) => s.symbol), day = (s?: number) => (s ? newYork(s * 1000).day : "none");
const prices = new Map<string, number | null | undefined>();
const kinds = new Map<string, string[]>(), put = (k: string, s: string) => kinds.set(k, [...(kinds.get(k) ?? []), s]);
for (let at = 0; at < all.length; at += 20) {
  const some = all.slice(at, at + 20), { spark } = (await (await bulk(sparkUrl(some.map(yahooName), Date.now()))).json()) as SparkAnswer;
  const by = new Map((spark.result ?? []).map((r) => [r.symbol, r.response?.[0]]));
  for (const symbol of some) {
    const e = by.get(yahooName(symbol)), head = day(e?.meta.regularMarketTime), list = day(e?.timestamp?.at(-1)), close = e?.indicators?.quote?.[0]?.close?.at(-1), last = e?.meta.regularMarketPrice;
    prices.set(symbol, close);
    put([head === "none" ? "no head" : head < DAY ? "head older" : "head of the day", list === DAY ? "list of the day" : list === "none" ? "no list" : "list older",
      close == null ? "empty" : last != null && close === last ? "same price" : last != null && Math.abs(close - last) <= 0.0051 ? "nearly the same price" : "other price"].join(", "), symbol);
  }
}
for (const [k, s] of [...kinds].sort((a, b) => b[1].length - a[1].length)) console.log(s.length, k, s.length > 400 ? "" : s.join(" "));
const old = [...kinds].filter(([k]) => k.startsWith("head older")), seen = new Map<string, string[]>();
for (const [k, symbols] of old) for (const symbol of symbols) {
  const found = await bulk(`https://query1.finance.yahoo.com/v8/finance/chart/${encodeURIComponent(yahooName(symbol))}?range=1mo&interval=1d`).then(async (r) => {
    const answer = (await r.json()) as never; const { bars } = parseChart(symbol, answer), bar = bars.findLast((b) => b.time === DAY), before = bars.findLast((b) => b.time < DAY), price = prices.get(symbol); return (price != null && before && isSame(price, before.close) ? "listed at the last close, " : "listed at another price, ") + (bar ? (bar.volume ? "volume" : "no volume") : "no such day") + (price != null && before ? (Math.abs(price - before.close) <= 0.0005 * before.close ? ", within 0.05%" : ", FURTHER " + (before.close < 1 ? "below a dollar" : "from a dollar on")) : ""); }).catch(() => "error");
  const key = `${k} -> by itself: ${found}`; seen.set(key, [...(seen.get(key) ?? []), symbol]);
}
for (const [k, s] of seen) console.log(s.length, k, s.length > 60 ? "" : s.join(" "));
process.exit();
