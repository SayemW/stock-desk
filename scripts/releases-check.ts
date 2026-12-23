// Checks a table of adjusted earnings, by quarters or of their growth, before it is made public: figures in the agreed columns, and
// no text of a release or address of a person. Says only where a fault is, never what it is.
//   node scripts/releases-check.ts FILE
import { readFileSync } from "node:fs";
import { twiceLine } from "./releases-twice.ts";

const DAY = /^\d{4}-\d\d-\d\d$/;
/** Empty where a release gives none. */
const PER_SHARE = /^(-?\d{1,6}(\.\d{1,4})?)?$/;
/**
 * After many reverse splits, an old figure on today's shares can be millions a share. It says nothing, and in the
 * table it would look like a telephone number, so it is left out.
 */
export const tooLarge = (x: number | null) => x !== null && Math.abs(x) >= 1e6;
export const perShare = (x: number | null) => (x === null || tooLarge(x) ? "" : String(x));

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

const SEC = String.raw`https:\/\/www\.sec\.gov\/Archives\/edgar\/data\/[\w./-]{1,150}`;
/** The table of the growth over three years. */
export const GROWTH_COLUMNS: typeof COLUMNS = [
  COLUMNS[0]!,
  ["end", /^(\d{4}-\d\d-\d\d)?$/],
  ["now", PER_SHARE],
  ["then", PER_SHARE],
  ["year_end", /^(\d{4}-\d\d-\d\d)?$/],
  ["year_now", PER_SHARE],
  ["year_then", PER_SHARE],
  ["filings", new RegExp(`^(${SEC}( ${SEC}){0,19})?$`)],
  ["how", /^[\w ()/:;+-]{1,400}$/],
];
const headOf = (columns: typeof COLUMNS) => columns.map(([name]) => name).join(",");

/** What is wrong with the table; empty if nothing is. */
export function faults(csv: string): string[] {
  const [head, ...rows] = csv.trimEnd().split(/\r?\n/);
  const columns = [COLUMNS, GROWTH_COLUMNS].find((c) => head === headOf(c));
  if (!columns) return ["line 1: not the agreed columns"];
  if (!rows.length) return ["no rows"];
  return rows.flatMap((row, i) => {
    const cells = row.split(",");
    if (cells.length !== columns.length) return [`line ${i + 2}: not ${columns.length} cells`];
    return columns.flatMap(([name, form], c) => (form.test(cells[c]!) ? [] : [`line ${i + 2}: ${name}`]));
  });
}

/** How far the releases got us, for the log. */
export function summary(csv: string): string {
  const [head, ...rows] = csv.trimEnd().split(/\r?\n/).map((r) => r.split(","));
  if (head!.join(",") === headOf(GROWTH_COLUMNS)) {
    return `${rows.length} companies; both ends of the last four quarters for ${rows.filter((r) => r[2] && r[3]).length}, of the last year for ${rows.filter((r) => r[5] && r[6]).length}.`;
  }
  const some = rows.filter((r) => r[2]), both = some.filter((r) => r[3]);
  const companies = (of: string[][]) => new Set(of.map((r) => r[0])).size;
  return `${rows.length} rows for ${companies(rows)} companies; adjusted EPS in ${some.length} (${companies(some)} companies), with the year before in ${both.length}; ${rows.filter((r) => !DAY.test(r[1]!)).length} without a quarter. ${twiceLine(csv)}`;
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
