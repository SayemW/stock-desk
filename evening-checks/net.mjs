// Notes each request (host, kind, status, no prices), and refuses all for a while: while the file CUT is there, or by CUT_AT: after
// CUT_AFTER requests of 20 symbols from then on, for CUT_FOR seconds.
import { appendFileSync, existsSync } from "node:fs";
const own = globalThis.fetch, LOG = process.env.NET, FLAG = process.env.CUT, at = process.env.CUT_AT ? Date.parse(process.env.CUT_AT) : Infinity, after = Number(process.env.CUT_AFTER ?? 5), span = Number(process.env.CUT_FOR ?? 240) * 1000;
let seen = 0, until = 0, was = false;
const note = (x) => appendFileSync(LOG, JSON.stringify({ t: new Date().toISOString(), ...x }) + "\n");
globalThis.fetch = async (input, init) => {
  const u = new URL(String(input?.url ?? input)), spark = /finance\/spark/.test(u.pathname), n = spark ? u.searchParams.get("symbols").split(",").length : 1, now = Date.now();
  const kind = spark ? "spark" : u.pathname.split("/").slice(0, 5).join("/").replace(/\/[^/]*$/, ""), range = u.searchParams.get("range") ?? undefined;
  if (spark && n >= 15 && now >= at && !until && ++seen > after) { until = now + span; note({ cut: "begins" }); }
  if (now < until || existsSync(FLAG)) { was = true; note({ host: u.host, kind, n, range, refused: true }); throw new TypeError("fetch failed", { cause: Object.assign(new Error(`getaddrinfo ENOTFOUND ${u.host}`), { code: "ENOTFOUND" }) }); }
  if (was) { was = false; note({ cut: "over" }); }
  try { const r = await own(input, init); note({ host: u.host, kind, n, range, status: r.status, ms: Date.now() - now }); return r; }
  catch (e) { note({ host: u.host, kind, n, range, failed: String(e?.cause?.code ?? e?.message) }); throw e; }
};
