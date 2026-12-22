// Checks the table of adjusted earnings before it is made public: figures in the agreed columns, and
// no text of a release or address of a person. Says only where a fault is, never what it is.
//   node scripts/releases-check.ts FILE
import { readFileSync } from "node:fs";

const DAY = /^\d{4}-\d\d-\d\d$/;
/** Empty where a release gives none. */
const PER_SHARE = /^(-?\d{1,6}(\.\d{1,4})?)?$/;

/** The columns in their order, and what each may hold. */
export const COLUMNS: readonly (readonly [name: string, form: RegExp])[] = [
  ["symbol", /^[A-Z][A-Z0-9.]{0,9}$/],
  ["quarter", /^(\d{4}-\d\d-\d\d)?$/],
  ["adjusted", PER_SHARE],
  ["adjusted_year_before", PER_SHARE],
  ["official", PER_SHARE],
  ["official_year_before", PER_SHARE],
  ["filing", /^(https:\/\/www\.sec\.gov\/Archives\/edgar\/data\/[\w./-]{1,150})?$/],
  // How it was found or why not, in a few words of our own.
  ["how", /^[\w ()/:+-]{1,80}$/],
];

/** What is wrong with the table; empty if nothing is. */
export function faults(csv: string): string[] {
  const [head, ...rows] = csv.trimEnd().split(/\r?\n/);
  if (head !== COLUMNS.map(([name]) => name).join(",")) return ["line 1: not the agreed columns"];
  if (!rows.length) return ["no rows"];
  return rows.flatMap((row, i) => {
    const cells = row.split(",");
    if (cells.length !== COLUMNS.length) return [`line ${i + 2}: not ${COLUMNS.length} cells`];
    return COLUMNS.flatMap(([name, form], c) => (form.test(cells[c]!) ? [] : [`line ${i + 2}: ${name}`]));
  });
}

/** How far the releases got us, for the log. */
export function summary(csv: string): string {
  const rows = csv.trimEnd().split(/\r?\n/).slice(1).map((r) => r.split(","));
  const some = rows.filter((r) => r[2]), both = some.filter((r) => r[3]);
  const companies = (of: string[][]) => new Set(of.map((r) => r[0])).size;
  return `${rows.length} rows for ${companies(rows)} companies; adjusted EPS in ${some.length} (${companies(some)} companies), with the year before in ${both.length}; ${rows.filter((r) => !DAY.test(r[1]!)).length} without a quarter.`;
}

if (import.meta.main) {
  const csv = readFileSync(process.argv[2] ?? "releases.csv", "utf8");
  const found = faults(csv);
  console.log(found.length ? found.slice(0, 40).join("\n") : summary(csv));
  if (found.length) {
    console.log(`${found.length} faults: the table isn't kept.`);
    process.exitCode = 1;
  }
}
