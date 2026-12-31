// Two evenings side by side: every filed figure, share count, letter, rating and industry rank that moved.
//   node evening-checks/filed.mjs 2026-12-30 2026-12-31          all, by name where there are few
//   node evening-checks/filed.mjs 2026-12-30 2026-12-31 SBS HG   some stocks in full
// Each folder holds ratings.json.gz and companies.sqlite (unpacked). A number that looks wrong here: run it through the
// app's own code first (`inSingleShares` for a share count, for one), or look at the page. The file isn't what is shown.
import { readFileSync } from "node:fs";
import { gunzipSync } from "node:zlib";
import { DatabaseSync } from "node:sqlite";

const [before, after, ...wanted] = process.argv.slice(2), days = [before, after];
const ratings = days.map((d) => JSON.parse(gunzipSync(readFileSync(`${d}/ratings.json.gz`))));
const companies = days.map((d) => new Map(new DatabaseSync(`${d}/companies.sqlite`, { readOnly: true }).prepare("SELECT symbol, data FROM companies WHERE data IS NOT NULL").all().map((r) => [r.symbol, JSON.parse(r.data)])));
const [was, now] = companies, both = [...now.keys()].filter((s) => was.has(s));
const few = (name, list, most = 60) => console.log(`\n${name}: ${list.length}${list.length ? `\n  ${list.slice(0, most).join("\n  ")}` : ""}${list.length > most ? "\n  …" : ""}`);
const line = (p) => `${p.end} ${p.announced ?? "-"} eps ${p.eps}${p.beforeSplit ? ` (before the split of ${p.beforeSplit})` : ""} sales ${p.sales}`;

if (wanted.length) {
  for (const s of wanted) for (const [i, c] of companies.entries()) {
    const x = c.get(s), grade = ratings[i].grades.ranks[s];
    console.log(`\n${s} ${days[i]}: ${x ? `shares ${x.shares}, EPS Rating ${grade?.earnings ?? "-"}, Business ${grade?.business ?? "-"}, RS ${ratings[i].prices.ratings[s]?.months12 ?? "-"}` : "no figures"}`);
    for (const p of [...(x?.quarters ?? []).slice(-6), ...(x?.years ?? []).slice(-3)]) console.log(`  ${line(p)}`);
  }
  process.exit();
}

console.log("without figures now:", [...was.keys()].filter((s) => !now.has(s)).join(" ") || "none", "| new:", [...now.keys()].filter((s) => !was.has(s)).join(" ") || "none");
for (const field of ["eps", "sales"]) {
  let same = 0;
  const moved = [], gone = [], came = [];
  for (const s of both) for (const kind of ["quarters", "years"]) {
    const old = new Map(was.get(s)[kind].map((p) => [p.end, p]));
    for (const p of now.get(s)[kind]) {
      const a = old.get(p.end)?.[field] ?? null, b = p[field], at = `${s} ${kind === "years" ? "year" : "quarter"} ${p.end}`;
      if (a === b) same++;
      else if (b === null) gone.push(`${at} ${a}`);
      else if (a === null) came.push(`${at} ${b}`);
      else moved.push(`${at} ${a} > ${b}`);
    }
  }
  console.log(`\n==== ${field}: ${same} the same`);
  few("moved", moved), few("gone", gone), few("new", came, 20);
}
few("Share counts that moved by more than 5%", both.flatMap((s) => {
  const a = was.get(s).shares, b = now.get(s).shares;
  return a === b || (a && b && Math.abs(b / a - 1) <= 0.05) ? [] : [`${s} ${a} > ${b}`];
}));

const compare = (name, of, least) => {
  const [a, b] = ratings.map(of), all = [...new Set([...Object.keys(a), ...Object.keys(b)])], has = all.filter((s) => a[s] != null && b[s] != null), size = (s) => Math.abs(a[s] - b[s]);
  console.log(`\n==== ${name}: ${has.length} in both, ${has.filter((s) => a[s] !== b[s]).length} moved | lost: ${all.filter((s) => a[s] != null && b[s] == null).join(" ") || "none"} | new: ${all.filter((s) => a[s] == null && b[s] != null).map((s) => `${s} ${b[s]}`).join(", ") || "none"}`);
  few(least ? `by ${least} or more` : "all", has.filter((s) => (least ? size(s) >= least : a[s] !== b[s])).map((s) => `${s} ${a[s]} > ${b[s]}`));
};
const each = (list, get) => Object.fromEntries(Object.entries(list).map(([s, v]) => [s, get(v)]));
compare("EPS Rating", (r) => each(r.grades.ranks, (g) => g.earnings), 3);
compare("Business letter", (r) => each(r.grades.ranks, (g) => g.business));
compare("RS Rating", (r) => each(r.prices.ratings, (g) => g.months12), 15);
compare("Industry rank", (r) => Object.fromEntries((r.groups?.groups ?? []).map((g) => [g.name, g.rank])), 8);
