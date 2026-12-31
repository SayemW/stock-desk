// A data folder for the evening at home: some 300 stocks with their days up to 21 December, as after nine days with the app closed.
import { DatabaseSync } from "node:sqlite";
import { copyFileSync, existsSync, mkdirSync, rmSync, writeFileSync } from "node:fs";
const E = process.env.E!, OUT = `${E}/data`;
if (existsSync(OUT)) throw new Error("there already");
mkdirSync(OUT, { recursive: true });
const from = new DatabaseSync(process.env.FROM!, { readOnly: true });
from.exec(`VACUUM INTO '${OUT}/stock-desk.sqlite'`); from.close();
const db = new DatabaseSync(`${OUT}/stock-desk.sqlite`);
const all = JSON.parse(String(db.prepare("SELECT value FROM cache WHERE key='symbols:3'").get()!.value)) as { symbol: string }[];
const traded = new Map<string, number>();
for (const r of db.prepare("SELECT symbol, bars FROM prices WHERE bars IS NOT NULL").iterate()) {
  const b = (JSON.parse(String(r.bars)) as { time: string; close: number; volume: number }[]).slice(-50);
  if (b.at(-1)?.time === "2026-12-21") traded.set(String(r.symbol), b.reduce((n, x) => n + x.close * x.volume, 0) / b.length);
}
const known = all.map((s) => s.symbol).filter((s) => traded.has(s)), order = known.toSorted((a, b) => traded.get(b)! - traded.get(a)!);
const own = db.prepare("SELECT symbol FROM watchlist_members").all().map((r) => String(r.symbol));
const splits = ["LGHL", "ONCY", "RENX", "SLBT", "VRAX", "OMSW", "ADBT", "ENLV", "TRAW", "SMX"];
const rest = order.slice(200), every = Math.floor(rest.length / 90), thin = rest.filter((_, i) => i % every === 0).slice(0, 90);
const chosen = new Set([...own, ...splits.filter((s) => all.some((a) => a.symbol === s)), ...order.slice(0, 200), ...thin]);
const list = all.filter((s) => chosen.has(s.symbol)), now = Date.now();
db.prepare("UPDATE cache SET value=?, fetched_at=? WHERE key='symbols:3'").run(JSON.stringify(list), now + 8 * 3_600_000);
db.prepare("UPDATE cache SET fetched_at=? WHERE key='etfs:1'").run(now);
db.exec("DELETE FROM cache WHERE key NOT IN ('symbols:3','etfs:1')");
const has = db.prepare("SELECT value FROM json_each(?)");
const js = JSON.stringify([...chosen]);
for (const t of ["prices", "companies", "share_counts"]) db.prepare(`DELETE FROM ${t} WHERE symbol NOT IN (SELECT value FROM json_each(?))`).run(js);
db.exec("VACUUM");
writeFileSync(`${E}/stocks.txt`, list.map((s) => s.symbol).join("\n"));
console.log({ list: list.length, prices: db.prepare("SELECT count(*) n FROM prices WHERE bars IS NOT NULL").get()!.n, reading: db.prepare("SELECT reading, count(*) n FROM prices GROUP BY 1").all(), missingSplits: splits.filter((s) => !list.some((a) => a.symbol === s)) });
