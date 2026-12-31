// facts.jsonl.gz -> per listed symbol, for its last 5 fiscal years: equity by SRC's code. Output JSONL. PART=i/n
import { createReadStream, writeFileSync } from "node:fs"; import { DatabaseSync } from "node:sqlite"; import { createInterface } from "node:readline"; import { createGunzip } from "node:zlib";
const { annualFigures } = await import(process.env.SRC + "server/financials.ts");
const [facts, release, out] = process.argv.slice(2) as [string, string, string];
const rows = new Map(new DatabaseSync(release, { readOnly: true }).prepare("SELECT symbol, data FROM companies WHERE outcome='ok'").all().map((r) => [String(r.symbol), JSON.parse(String(r.data))]));
const T: Record<string, string[]> = { own: ["StockholdersEquity", "EquityAttributableToOwnersOfParent", "PartnersCapital", "MembersEquity"], whole: ["StockholdersEquityIncludingPortionAttributableToNoncontrollingInterest", "Equity", "PartnersCapitalIncludingPortionAttributableToNoncontrollingInterest"], part: ["MinorityInterest", "NoncontrollingInterests", "PartnersCapitalAttributableToNoncontrollingInterest", "MembersEquityAttributableToNoncontrollingInterest"] };
const res: string[] = [];
for await (const line of createInterface({ input: createReadStream(facts).pipe(createGunzip()), crlfDelay: Infinity })) {
  const c = JSON.parse(line), syms = [...new Set<string>(c.tickers.map((t: string) => t.replaceAll("-", ".")))].filter((s) => rows.has(s));
  for (const s of syms) {
    const r = rows.get(s), ends: string[] = (r.annuals ?? []).map((a: any) => a.end); if (!ends.length) continue;
    const all = { ...c.facts?.["us-gaap"], ...c.facts?.["ifrs-full"] }, at = (k: string, e: string) => T[k]!.filter((t) => Object.values(all[t]?.units ?? {}).flat().some((f: any) => f.end === e));
    res.push(JSON.stringify({ symbol: s, years: ends.map((e, i) => ({ end: e, was: r.annuals[i].equity, ni: r.annuals[i].netIncome, now: annualFigures(c, e).equity, own: at("own", e), whole: at("whole", e), part: at("part", e) })) }));
  }
}
writeFileSync(out, res.join("\n") + "\n"); console.log(res.length);
