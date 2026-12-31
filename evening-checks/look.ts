// One look at the app at home: TAG=name [PAGE=1]. Writes a snapshot (local only) and prints counts, days and times, no prices.
import { DatabaseSync } from "node:sqlite";
import { writeFileSync, readFileSync, appendFileSync } from "node:fs";
const E = process.env.E!, TAG = process.env.TAG!, AT = "http://localhost:4631/api/";
const list = readFileSync(`${E}/stocks.txt`, "utf8").trim().split("\n"), get = async (p: string) => { const t = Date.now(), r = await fetch(AT + p); return { s: r.status, ms: Date.now() - t, a: await r.json() as any }; };
const count = (xs: Iterable<unknown>) => { const m: Record<string, number> = {}; for (const x of xs) m[String(x)] = (m[String(x)] ?? 0) + 1; return m; };
const db = new DatabaseSync(`${E}/data/stock-desk.sqlite`, { readOnly: true });
const stored: Record<string, any> = {};
for (const r of db.prepare("SELECT symbol, outcome, bars, fetched_at FROM prices").all()) { const b = r.bars ? JSON.parse(String(r.bars)) : [], l = b.at(-1); stored[String(r.symbol)] = { ...l, outcome: r.outcome, at: new Date(Number(r.fetched_at)).toISOString(), n: b.length, before: b.at(-2)?.close }; }
const status = await get("status"), quotes = { a: {} as any }; for (let i = 0; i < list.length; i += 100) Object.assign(quotes.a, (await get("alert-quotes?" + list.slice(i, i + 100).map((s) => `symbol=${s}`).join("&"))).a);
const ids = ["price", "change", "combined", "strength12", "earnings", "business", "volume", "volumeVsAverage", "marketValue", "groupName", "groupRank"];
const measures = (await get("measures")).a as { id: string }[], used = (process.env.IDS?.split(",") ?? ids).filter((i) => measures.some((m) => m.id === i));
const vr = await fetch(AT + "values", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ symbols: list, ids: used }) }), values = await vr.json() as any;
const groups = await get("groups"), ratings = await get("ratings"), market = await get("market"), first = groups.a.groups?.[0];
const g = first ? await get(`history/${encodeURIComponent(first.symbol ?? first.id ?? first.name)}`) : null;
const row = await get("row/AAPL");
const out = { t: new Date().toISOString(), tag: TAG,
  stored: { days: count(Object.values(stored).map((x) => `${x.time}${x.partial ? " partial" : ""}`)), outcome: count(Object.values(stored).map((x) => x.outcome)), oldest: Object.values(stored).map((x) => x.at).sort()[0], newest: Object.values(stored).map((x) => x.at).sort().at(-1), noOpen: Object.values(stored).filter((x) => x.open === 0).length },
  status: status.a, alertDays: count(Object.values(quotes.a).map((q: any) => q?.date)), values: { s: vr.status, asOf: values.asOf, keys: Object.keys(values), day: values.day },
  ratingsDay: ratings.a?.date, groups: { s: groups.s, asOf: groups.a.asOf, n: groups.a.groups?.length, error: groups.a.error }, groupLast: g && { s: g.s, last: g.a.bars?.at(-1)?.time }, row: { asOf: row.a.asOf, keys: Object.keys(row.a) }, times: market.a.times, finalVolumes: (() => { try { return Object.fromEntries(db.prepare("SELECT day, count(*) n FROM final_volumes GROUP BY 1").all().map((r) => [r.day, r.n])); } catch { return null; } })(), evenings: db.prepare("SELECT * FROM evenings").all() };
writeFileSync(`${E}/snap-${TAG}.json`, JSON.stringify({ ...out, stock: stored, alerts: quotes.a, table: values }));
appendFileSync(`${E}/looks.jsonl`, JSON.stringify(out) + "\n"); console.log(JSON.stringify(out, null, 1));
if (process.env.PAGE) {
  const { openBrowser } = await import("../scripts/browser.ts"), page = await openBrowser(1440, 900);
  await page.open(`http://localhost:4631/#${process.env.SYM ?? "AAPL"}`);
  await page.tab.waitForSelector("#chartside:not(.waiting) #legend span", { state: "attached", timeout: 30000 }).catch(() => console.log("no legend"));
  await page.tab.waitForTimeout(3000);
  await page.tab.screenshot({ path: `${E}/page-${TAG}.png` });
  console.log("errors", page.errors, "|", (await page.tab.locator("header, .top, #top").first().innerText().catch(() => "")).replace(/\s+/g, " ").slice(0, 400));
  await page.close();
}
process.exit(0);
