// The fiscal year's official earnings per share that a results release gives in the same row as a fourth quarter's, from
// the tables that are kept of it. Is it the year we have, then the quarter is of the same accounts, too.
import type { Table } from "./html-tables.ts";
import { releaseEps, type Pair } from "./release-eps.ts";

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

/** To the cent, on whatever shares. */
export const isSame = (a: number | null | undefined, b: number | null | undefined) => a != null && b != null && Math.abs(a - b) < 0.00501;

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

/** A quarter's figure in a release, and which of the release's two it is: the newest, or that of the year before. `end` is the newest's last day. */
interface Beside { end: string; eps: number; side: keyof Pair }

/**
 * The year beside it. `filed` are the years we have: of two figures in the row, as before and after something was put right,
 * ours counts. `factor` is what one of today's shares was when the release came out.
 */
export function yearBeside(tables: readonly Table[], { end, eps, side }: Beside, filed: Pair, factor: number): number | null {
  if (!tables.length) return null;
  const then = (x: number | null) => (x === null ? null : Number((x * factor).toFixed(4))), page = pageOf(rowsWith(tables, then(eps)!));
  const read = (official: Pair) => releaseEps(page, { end, months: 12, official, derived: true, number: 4 }).official[side];
  const found = read({ now: then(filed.now), before: then(filed.before) }) ?? read({ now: null, before: null });
  return found === null ? null : Number((found / factor).toFixed(4));
}
