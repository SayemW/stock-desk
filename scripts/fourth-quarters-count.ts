// What the results releases say of each fourth quarter that is only worked out, and of the fiscal year beside it: is the
// year the one we have, then the quarter is of the same accounts. From what scripts/releases-all.ts has kept; it asks nobody:
//   DATA_DIR=... node scripts/fourth-quarters-count.ts COMPANIES.sqlite OUT.csv
import { writeFileSync } from "node:fs";
import { DatabaseSync } from "node:sqlite";
import type { Kept } from "../src/server/adjusted.ts";
import { sinceSplit } from "../src/server/releases.ts";
import { statementsIn } from "../src/server/release-statements.ts";
import type { Table } from "../src/shared/html-tables.ts";
import { daysBetween } from "../src/shared/periods.ts";
import { releaseEps, type Pair } from "../src/shared/release-eps.ts";
import type { Company, Period, Split } from "../src/shared/types.ts";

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

const isSame = (a: number | null, b: number | null) => a !== null && b !== null && Math.abs(a - b) < 0.00501;

/** An amount a share as a table has it: "$0.33", "(1.20)". */
function amountOf(text: string): number | null {
  const found = /^[-–—−($€£\s]*(\d*\.\d+)\s*\)?$/.exec(text);
  return found ? Number(found[1]) * (/^[^\d.]*[-–—−(]/.test(text) ? -1 : 1) : null;
}
/** Of the rows with amounts a share only those with this one, and all headings: what's read from them is of the quarter's own row. */
const rowsWith = (tables: readonly Table[], amount: number): Table[] => tables.map(({ before, rows }) => ({ before, rows: rows.filter((row) => {
  const amounts = row.flatMap(({ text }) => amountOf(text) ?? []);
  return !amounts.length || amounts.some((x) => isSame(x, amount));
}) }));

/** `year` is read knowing the one we have, `blind` without: another where the row has two, or none where they don't agree. */
export interface Line { end: string; from: "own" | "later"; workedOut: number; given: number; filedYear: number | null; isInTables: boolean; year: number | null; blind: number | null }

/** Of one release: the year up to the quarter's end, in the quarter's own row. `factor` is what one of today's shares was then. */
function yearsOf(tables: readonly Table[], { end, given, side }: { end: string; given: number; side: keyof Pair }, filed: Pair, factor: number): Pick<Line, "isInTables" | "year" | "blind"> {
  const then = (x: number | null) => (x === null ? null : Number((x * factor).toFixed(4))), today = (x: number | null) => (x === null ? null : Number((x / factor).toFixed(4)));
  const own = rowsWith(tables, then(given)!), isInTables = own.some(({ rows }) => rows.some((row) => row.some(({ text }) => amountOf(text) !== null)));
  const read = (known: Pair) => releaseEps(pageOf(own), { end, months: 12, official: known, derived: true, number: 4 }).official[side];
  const blind = today(read(NONE));
  return { isInTables, year: today(read({ now: then(filed.now), before: then(filed.before) })) ?? blind, blind };
}

/** `tables` gives what was kept of a filing, by the address of its index. */
export function linesOf(company: Pick<Company, "quarters" | "years">, splits: readonly Split[], said: Kept["said"], tables: (filing: string) => Table[]): Line[] {
  const releases = Object.entries(said).flatMap(([key, one]) => (key.endsWith(" 3") ? [one] : []));
  const yearAt = (end: string, back = 0) => at(company.years, end, back)?.eps ?? null;
  return company.quarters.flatMap(({ end, eps, epsDerived, epsEstimated }) => {
    if (!epsDerived || epsEstimated || eps === null) return [];
    return ([["own", "now", 0], ["later", "before", -YEAR]] as const).flatMap(([from, side, back]): Line[] => {
      const one = releases.find((r) => r.official[side] !== null && Math.abs(daysBetween(r.end, end) - back) <= NEAR);
      if (!one) return [];
      const given = one.official[side]!, found = one.filing ? tables(one.filing) : [], filed = { now: yearAt(one.end), before: yearAt(one.end, YEAR) };
      return [{ end, from, workedOut: eps, given, filedYear: yearAt(end), ...yearsOf(found, { end: one.end, given, side }, filed, sinceSplit(splits, one.filed)) }];
    });
  });
}

export function summary(all: readonly Line[]): string {
  const both = all.filter((l) => l.year !== null && l.filedYear !== null), same = both.filter((l) => isSame(l.year, l.filedYear)), only = same.filter((l) => !isSame(l.blind, l.filedYear));
  return `Releases with a fourth quarter's figure: ${all.length}; in a row of the tables kept: ${all.filter((l) => l.isInTables).length}; with the year beside it: ${both.length}; the same as filed: ${same.length}, ${only.length} of them only by looking for it`;
}

if (process.argv[1]?.endsWith("fourth-quarters-count.ts")) {
  const [companies, out] = process.argv.slice(2);
  if (!companies || !out) throw new Error("Say where the companies are, and where to write the table");
  const { db } = await import("../src/server/db.ts");
  const find = new DatabaseSync(companies, { readOnly: true }).prepare("SELECT data, filed FROM companies WHERE symbol = ? AND data IS NOT NULL");
  const rows: string[] = [], all: Line[] = [];
  for (const row of db.prepare("SELECT symbol, data FROM adjusted ORDER BY symbol").iterate()) {
    const symbol = String(row.symbol), company = find.get(symbol);
    if (!company) continue;
    const { said } = JSON.parse(String(row.data)) as Kept;
    // Behind the numbers of its newest filings stand the splits that a company's figures were read with.
    const splits = JSON.parse(/\[.*\]/.exec(String(company.filed))?.[0] ?? "[]") as Split[];
    for (const line of linesOf(JSON.parse(String(company.data)) as Company, splits, said, (filing) => statementsIn(filing.slice(0, filing.lastIndexOf("/"))))) {
      all.push(line);
      rows.push([symbol, line.end, line.from, line.workedOut, line.given, line.filedYear ?? "", line.isInTables ? 1 : 0, line.year ?? "", line.blind ?? ""].join(","));
    }
  }
  console.log(summary(all));
  writeFileSync(out, ["symbol,quarter,release,worked_out,given,filed_year,in_tables,year,year_blind", ...rows].join("\n") + "\n");
}
