// What the app itself shows of a day's file, for the companies whose numbers changed on 31 December, and who changed since the day before.
// DATA_DIR=$(mktemp -d) node evening-checks/release-look.ts NEW.sqlite [OLD.sqlite]
import { DatabaseSync } from "node:sqlite";
if (!process.env.DATA_DIR) throw new Error("Set DATA_DIR to a new, empty folder: this writes into it.");
const { db } = await import("../src/server/db.ts"), { storedCompany } = await import("../src/server/companies.ts");
const { basisOf } = await import("../src/shared/later-splits.ts"), corrections = await import("../src/shared/corrections.ts");
const [now, old] = process.argv.slice(2).map((path) => new Map(new DatabaseSync(path, { readOnly: true }).prepare("SELECT * FROM companies WHERE data IS NOT NULL").all().map((r) => [String(r.symbol), r])));
if (!now) throw new Error("Which file?");
const put = db.prepare("INSERT OR REPLACE INTO companies (symbol, outcome, filed, data, checked_at, older) VALUES (?, 'ok', ?, ?, ?, ?)");
// The app has the splits from its prices, which aren't in the file: here those the figures were read with, and those looked up by hand.
const splitsOf = (s: string, filed: string) => { const known = basisOf(filed)?.splits ?? []; return [...known, ...corrections.CORRECTIONS.filter((x) => x.symbol === s && !known.some((k) => k.date === x.date)).map(({ date, ratio }) => ({ date, ratio }))]; };
const shown = (s: string) => { const r = now.get(s); if (!r) return undefined; put.run(s, r.filed!, r.data!, r.checked_at!, r.older ?? null); return storedCompany(s, undefined, splitsOf(s, String(r.filed))); };
const m = (n?: number | null) => (n ? `${(n / 1e6).toFixed(1)}m` : "–");
const say = (title: string, symbols: string, want: string) => { console.log(`\n${title} (${want})`); for (const s of symbols.split(" ")) { const c = shown(s); console.log(" ", s, c ? m(c.shares) : "not in the file"); } };
say("Several classes of shares", "MBLY HG", "824.0m and 100.9m until their next report");
say("Merged blank checks", "OAKH GVAI NTH ELRY AGXI RMTX EVRL AVZO VESI MTRI", "a dash until their first own report");
say("Blank checks with a report since", "FDGX NTAQ TRLN", "a number");
say("Partnerships", "BEP BIP BN", "see #640");
const mtxl = shown("MTXL"); console.log("\nMTXL, last quarters (the newest -2.72 on the new shares, and no number of shares)");
console.log(" ", m(mtxl?.shares), " ", mtxl?.quarters.slice(-4).map((q) => `${q.end} ${q.eps?.toFixed(2) ?? "–"}${q.beforeSplit ? "*" : ""}`).join("  "));
const sbs = shown("SBS"); console.log("\nSBS, years (0.284 0.674 0.914 1.03 2.80 2.47, without *)");
console.log(" ", sbs?.years.map((y) => `${y.end.slice(0, 4)} ${y.eps?.toFixed(3) ?? "–"}${y.beforeSplit ? "*" : ""}`).join("  "));
if (old) {
  const marks = (r?: Record<string, unknown>) => (r ? (String(r.data).match(/"beforeSplit"/g) ?? []).length : 0), last = (r?: Record<string, unknown>) => (r ? (JSON.parse(String(r.data)).shares as number | null) : null);
  const all = [...now.keys()], moved = all.filter((s) => marks(now.get(s)) !== marks(old.get(s)));
  const lost = all.filter((s) => last(old.get(s)) && !last(now.get(s))), got = all.filter((s) => old.has(s) && !last(old.get(s)) && last(now.get(s)));
  console.log(`\nIn the files: ${now.size} companies, ${old.size} the day before`);
  console.log(`Other marks of an old split: ${moved.length}: ${moved.map((s) => `${s} ${marks(old.get(s))}>${marks(now.get(s))}`).join(", ")}`);
  console.log(`Lost their number of shares: ${lost.length}: ${lost.join(" ")}\nGot one: ${got.length}: ${got.join(" ")}`);
}
