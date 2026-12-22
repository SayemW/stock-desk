// Puts tables together that a page's end cuts in two: the second part has no headings of its own.
import type { Cell, Table } from "./html-tables.ts";

const FIGURE = /^[^\da-z]{0,4}\d[\d,]*(?:\.\d+)?[)*]*$|^[—–-]$/i;
const isYear = (text: string) => /^20[1-4]\d$/.test(text);

/** Where the figures of a row end, by columns; null for a row that has fewer than two, or may be a heading. */
function placesOf(row: readonly Cell[]): string | null {
  const figures = row.filter((c) => c.from > 0 && FIGURE.test(c.text));
  return figures.length > 1 && !figures.some((c) => isYear(c.text)) ? figures.map((c) => c.to).join(" ") : null;
}

/** A row by its figures, with those of three digits and more only: small ones can be alike by chance. */
function figuresIn(row: readonly Cell[]): string | null {
  const found = row.filter((c) => c.from > 0 && FIGURE.test(c.text)).map((c) => c.text.replace(/\D/g, ""));
  return found.length > 1 && found.every((f) => f.length > 2) && !row.some((c) => isYear(c.text)) ? found.join(" ") : null;
}

/** Nothing but a page's number and the like. */
const PAGE_END = /^\s*(?:\d{1,3}|exhibit \d+(?:\.\d+)?|table of contents|\(?(?:continued|unaudited)\)?|\s)*$/i;

/** The words over the first figures say nothing of a period. */
function hasNoHeadings(rows: readonly Cell[][]): boolean {
  const first = rows.findIndex((row) => placesOf(row) !== null);
  return first >= 0 && rows.slice(0, first).every((row) => row.filter((c) => c.text).length < 2 && !row.some((c) => /\d|\bended\b|\bquarter|\bmonths?\b|\byear/i.test(c.text)));
}

function follows(next: Table, last: Table): boolean {
  if (!hasNoHeadings(next.rows)) return false;
  const places = new Set(last.rows.map(placesOf));
  // Of a cut table every row stands in the columns of the first part.
  if (!next.rows.every((row) => { const at = placesOf(row); return at === null || places.has(at); })) return false;
  if (PAGE_END.test(next.before)) return true;
  // Or it begins again with a row of the table before it, as net income.
  const before = new Set(last.rows.map(figuresIn));
  return next.rows.some((row) => { const own = figuresIn(row); return own !== null && before.has(own); });
}

export function joined(tables: readonly Table[]): Table[] {
  const done: Table[] = [];
  for (const table of tables) {
    const last = done.at(-1);
    if (!last || !follows(table, last)) done.push(table);
    // What stands between the two is a line over the rows that follow.
    else done[done.length - 1] = { before: last.before, rows: [...last.rows, ...(PAGE_END.test(table.before) ? [] : [[{ text: table.before.trim(), from: 0, to: 1 }]]), ...table.rows] };
  }
  return done;
}
