// A trial, never for main: all companies of the facts file by one way of taking the sales, in the form of a release's companies.sqlite.
//   LABELS=foot node scripts/labels-trial.ts facts.jsonl.gz RELEASE/companies.sqlite OUT.sqlite
// Companies that aren't in the facts file keep the release's row. The days of announcements come from the release too.
import { copyFileSync, createReadStream } from "node:fs";
import { DatabaseSync } from "node:sqlite";
import { createInterface } from "node:readline";
import { createGunzip } from "node:zlib";
import { shareCounts } from "../src/server/facts.ts";
import { annualFigures, financials, trailing, yearlyReturns } from "../src/server/financials.ts";
import { shortFigures } from "../src/shared/older-figures.ts";

const [facts, release, out] = process.argv.slice(2) as [string, string, string];
copyFileSync(release, out);
const db = new DatabaseSync(out), put = db.prepare("UPDATE companies SET data = ?, older = ? WHERE symbol = ?");
const rows = new Map(db.prepare("SELECT symbol, filed, data FROM companies WHERE outcome = 'ok'").all().map((r) => [String(r.symbol), r]));
const splitsOf = (filed: unknown) => JSON.parse(String(filed).match(/\[.*\]/)?.[0] ?? "[]");
let done = 0;
db.exec("BEGIN");
for await (const line of createInterface({ input: createReadStream(facts).pipe(createGunzip()), crlfDelay: Infinity })) {
  const c = JSON.parse(line);
  for (const symbol of new Set<string>(c.tickers.map((t: string) => t.replaceAll("-", ".")))) {
    const row = rows.get(symbol);
    if (!row) continue;
    const splits = splitsOf(row.filed), was = JSON.parse(String(row.data)), told = new Map<string, string | null>([...was.quarters, ...was.years].map((p) => [p.end, p.announced]));
    const { quarters, years, currency } = financials(c, splits), counts = shareCounts(c, splits), dated = (list: typeof quarters) => list.map((p) => ({ ...p, announced: told.get(p.end) ?? null }));
    put.run(JSON.stringify({
      symbol, sic: was.sic, industry: was.industry, ...(currency && { currency }), quarters: dated(quarters.slice(-9)),
      trailing: { eps: trailing(quarters, "eps"), sales: trailing(quarters, "sales") }, trailing5: { eps: trailing(quarters, "eps", [5]), sales: trailing(quarters, "sales", [5]) },
      years: dated(years.slice(-6)), annuals: yearlyReturns(c, years.slice(-5).map((y) => y.end)), annual: annualFigures(c, years.findLast((y) => y.eps !== null || y.sales !== null)?.end),
      shares: counts.at(-1)?.shares ?? null, counts,
    }), JSON.stringify(shortFigures({ quarters: quarters.slice(0, -9), years: years.slice(0, -6), missing: [] })), symbol);
    done++;
  }
}
db.exec("COMMIT");
console.log(process.env.LABELS ?? "today", done, "companies of", rows.size);
