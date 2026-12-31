// What the results releases say of each fourth quarter that is only worked out, and of the fiscal year beside it: is the
// year the one we have, then the quarter is of the same accounts. From what scripts/releases-all.ts has kept; it asks nobody:
//   DATA_DIR=... node scripts/fourth-quarters-count.ts COMPANIES.sqlite OUT.csv
import { writeFileSync } from "node:fs";
import { DatabaseSync } from "node:sqlite";
import type { Kept } from "../src/server/adjusted.ts";
import { statementsIn } from "../src/server/release-statements.ts";
import type { Table } from "../src/shared/html-tables.ts";
import { daysBetween } from "../src/shared/periods.ts";
import { releaseEps, type Pair } from "../src/shared/release-eps.ts";
import type { Company, Period } from "../src/shared/types.ts";

const NEAR = 11, YEAR = 364.5, NONE: Pair = { now: null, before: null };
const at = (list: readonly Period[], end: string, back = 0) => list.find((p) => Math.abs(daysBetween(p.end, end) - back) <= NEAR);

const escaped = (text: string) => text.replaceAll("&", "&amp;").replaceAll("<", "&lt;");
/** Tables that were kept without their empty cells, as a page that the reader of releases takes. */
export const pageOf = (tables: readonly Table[]) => tables.map(({ before, rows }) => `<p>${escaped(before)}</p><table>${rows.map((row) => {
  let column = 0;
  return `<tr>${row.map(({ from, to, text }) => {
    const gap = from > column ? `<td colspan="${from - column}"></td>` : "";
    column = to;
    return `${gap}<td colspan="${to - from}">${escaped(text)}</td>`;
  }).join("")}</tr>`;
}).join("")}</table>`).join("");

export interface Line { end: string; from: "own" | "later"; workedOut: number; given: number; filedYear: number | null; year: number | null }

/** Of one release: the quarter in question, and the year up to its end, on the shares of the day we have. */
function lineOf(html: string, end: string, official: Pair, side: keyof Pair, filedYear: number | null): number | null {
  const read = (months: number, known: Pair) => releaseEps(html, { end, months, official: known, derived: true, number: 4 }).official[side];
  const quarter = read(3, NONE), given = official[side]!;
  // The tables are as they were filed; a split since then shows at the quarter's own figure.
  const scale = quarter && given && Math.abs(quarter / given - 1) > 0.02 ? quarter / given : 1;
  const known: Pair = { ...NONE, [side]: filedYear === null ? null : Number((filedYear * scale).toFixed(4)) };
  const year = read(12, known) ?? read(12, NONE);
  return year === null ? null : Number((year / scale).toFixed(4));
}

/** `tables` gives what was kept of a filing, by the address of its index. */
export function linesOf(company: Pick<Company, "quarters" | "years">, said: Kept["said"], tables: (filing: string) => Table[]): Line[] {
  const releases = Object.entries(said).flatMap(([key, one]) => (key.endsWith(" 3") ? [one] : []));
  return company.quarters.flatMap(({ end, eps, epsDerived, epsEstimated }) => {
    if (!epsDerived || epsEstimated || eps === null) return [];
    const filedYear = at(company.years, end)?.eps ?? null;
    return ([["own", "now", 0], ["later", "before", -YEAR]] as const).flatMap(([from, side, back]): Line[] => {
      const one = releases.find((r) => r.official[side] !== null && Math.abs(daysBetween(r.end, end) - back) <= NEAR);
      if (!one) return [];
      const found = one.filing ? tables(one.filing) : [];
      return [{ end, from, workedOut: eps, given: one.official[side]!, filedYear, year: found.length ? lineOf(pageOf(found), one.end, one.official, side, filedYear) : null }];
    });
  });
}

if (process.argv[1]?.endsWith("fourth-quarters-count.ts")) {
  const [companies, out] = process.argv.slice(2);
  if (!companies || !out) throw new Error("Say where the companies are, and where to write the table");
  const { db } = await import("../src/server/db.ts");
  const find = new DatabaseSync(companies, { readOnly: true }).prepare("SELECT data FROM companies WHERE symbol = ? AND data IS NOT NULL");
  const rows: string[] = [];
  let withYear = 0, same = 0;
  for (const row of db.prepare("SELECT symbol, data FROM adjusted ORDER BY symbol").iterate()) {
    const symbol = String(row.symbol), company = find.get(symbol);
    if (!company) continue;
    const { said } = JSON.parse(String(row.data)) as Kept;
    for (const line of linesOf(JSON.parse(String(company.data)) as Company, said, (filing) => statementsIn(filing.slice(0, filing.lastIndexOf("/"))))) {
      if (line.year !== null && line.filedYear !== null) withYear++;
      if (line.year !== null && line.filedYear !== null && Math.abs(line.year - line.filedYear) < 0.00501) same++;
      rows.push([symbol, line.end, line.from, line.workedOut, line.given, line.filedYear ?? "", line.year ?? ""].join(","));
    }
  }
  console.log(`Releases with a fourth quarter's figure: ${rows.length}; with the year beside it: ${withYear}; the same as filed: ${same}`);
  writeFileSync(out, ["symbol,quarter,release,worked_out,given,filed_year,year", ...rows].join("\n") + "\n");
}
