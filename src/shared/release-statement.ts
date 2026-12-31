// Picks the tables of a results release that have sales and profit in them: the income statement, and
// the highlights before it.
import { readTables, type Table } from "./html-tables.ts";

// A footnote's number often stands right behind the word.
const SALES = /\b(?:sales|revenues?|net interest income)(?![a-z])/i;
const EARNED = "(?:income|earnings|loss|profit)(?![a-z])";
const PROFIT = new RegExp(`\\b(?:net|consolidated|attributable)\\b[^.;]{0,60}\\b${EARNED}|\\b${EARNED}[^.;]{0,40}\\b(?:attributable|for the (?:period|year|quarter))\\b|^profit(?![a-z])(?! before)`, "i");
/** A sum as it's written there: "1,234", "1,234.5" or "12.3", also in brackets. */
const FIGURE = /^[^\da-z]{0,4}\d[\d,]*(?:\.\d+)?[)*]*$/i;

const MOST_TABLES = 6, MOST_ROWS = 90;

/** A table with only the cells that have something in them. */
export interface Short { before: string; rows: [from: number, to: number, text: string][][] }

/** Whether a row of this name has two figures or more. */
export const hasRow = ({ rows }: Table, label: RegExp) => rows.some((row) => {
  const first = row.find((c) => c.text);
  return first !== undefined && label.test(first.text) && row.filter((c) => c !== first && FIGURE.test(c.text)).length > 1;
});

/** Without the names, addresses and numbers for the press, which often stand right before the first table. */
const withoutContacts = (text: string) => text.replace(/^.*(?:\S@\S+|\+\d{1,3}[ .(-]*\d[\d ().-]{5,}\d|\(?\b\d{3}\)?[ .-]\d{3}[ .-]\d{4}\b)/s, "").trimStart();
export const hasContact = (text: string) => withoutContacts(text) !== text.trimStart();

/** A table without empty cells, and without the rows that name whom to ask. */
export const shortened = ({ before, rows }: Table): Short => ({
  before: withoutContacts(before),
  rows: rows.map((row) => row.flatMap((c): Short["rows"][number] => (c.text ? [[c.from, c.to, c.text]] : []))).filter((row) => row.length && !row.some(([, , text]) => hasContact(text))).slice(0, MOST_ROWS),
});

export const statementsOf = (html: string): Short[] =>
  readTables(html).filter((table) => hasRow(table, SALES) && hasRow(table, PROFIT)).slice(0, MOST_TABLES).map(shortened);

/** The same as the reader of releases takes them. */
export const fullTables = (short: readonly Short[]): Table[] =>
  short.map(({ before, rows }) => ({ before, rows: rows.map((row) => row.map(([from, to, text]) => ({ from, to, text }))) }));
