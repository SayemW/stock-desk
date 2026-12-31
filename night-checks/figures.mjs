// A stock's earnings per share, share count and known splits in two days' releases, side by side: whether a split is in all of them.
//   node night-checks/figures.mjs RWT 2026-12-31 2027-01-04
import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { gunzipSync } from "node:zlib";
const [, , symbol, ...days] = process.argv, folder = mkdtempSync(join(tmpdir(), "releases-"));
for (const day of days) {
  const dir = join(folder, day);
  execFileSync("gh", ["release", "download", `data-${day}`, "-R", "SayemW/stock-desk", "-p", "companies.sqlite.gz", "-D", dir]);
  writeFileSync(join(dir, "companies.sqlite"), gunzipSync(readFileSync(join(dir, "companies.sqlite.gz"))));
  const row = new DatabaseSync(join(dir, "companies.sqlite"), { readOnly: true }).prepare("SELECT filed, data FROM companies WHERE symbol = ?").get(symbol);
  const { quarters = [], years = [], counts = [], shares } = JSON.parse(row?.data ?? "{}");
  console.log(`${symbol} on ${day}: shares ${shares}, newest count ${JSON.stringify(counts.at(-1) ?? null)}`);
  console.log("  quarters", quarters.slice(-4).map((q) => `${q.end} ${q.eps}`).join(", "), "| years", years.slice(-2).map((y) => `${y.end} ${y.eps}`).join(", "));
  console.log("  splits known", /\[.*\]/.exec(row?.filed ?? "")?.[0] ?? "none");
}
