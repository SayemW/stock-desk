// Business letters with the equity of each code. usage: equity-letters.mts OLD.jsonl NEW.jsonl OUT.json DAY-DIR DAY
import fs from 'node:fs'; const R = process.env.SRC!, DAY = process.argv[5]!;
const { allCompanies } = await import(R + 'server/companies.ts'); const { db } = await import(R + 'server/db.ts'); const { takeAdjusted } = await import(R + 'server/adjusted-release.ts'); const { companyGrades } = await import(R + 'server/company-grades.ts');
const rel = JSON.parse(fs.readFileSync(DAY + '/ratings.json', 'utf8')); takeAdjusted(rel.adjusted); const all = Object.keys(rel.grades.ranks);
db.exec(`ATTACH '${DAY}/companies.sqlite' AS rel; DELETE FROM companies; INSERT INTO companies SELECT * FROM rel.companies; DETACH rel`);
const L = (f: string) => new Map(fs.readFileSync(f, 'utf8').trim().split('\n').map((l) => { const d = JSON.parse(l); return [d.symbol, d]; }));
const O = L(process.argv[2]!), N = L(process.argv[3]!), cs = [...allCompanies(all)] as any[];
const blank = new Set(cs.filter((c) => c.sic === '6770' || (rel.grades.ranks[c.symbol]?.business === null && rel.grades.ranks[c.symbol]?.earnings === null)).map((c) => c.symbol));
const day = process.argv[6]!, g0 = companyGrades(cs, day, true, blank).ranks as any; let moved = 0;
for (const c of cs) { const o = O.get(c.symbol) as any, n = N.get(c.symbol) as any; if (!o) continue;
  c.annuals = c.annuals.map((a: any, i: number) => { const x = o.years[i], y = n.years[i]; if (x.now === y.now) return a; moved++; return { ...a, equity: y.now }; });
  const end = c.years.findLast((y: any) => y.eps !== null || y.sales !== null)?.end, i = c.annuals.findIndex((a: any) => a.end === end); if (i >= 0 && o.years[i].now !== n.years[i].now) c.annual = { ...c.annual, equity: n.years[i].now }; }
const g1 = companyGrades(cs, day, true, blank).ranks as any;
fs.writeFileSync(process.argv[4]!, JSON.stringify(Object.fromEntries(all.map((s) => [s, [rel.grades.ranks[s].business, g0[s]?.business ?? null, g1[s]?.business ?? null, g0[s]?.earnings ?? null, g1[s]?.earnings ?? null]]))));
console.log('years changed', moved, 'baseline off the release', all.filter((s) => (g0[s]?.business ?? null) !== rel.grades.ranks[s].business).length); process.exit(0);
