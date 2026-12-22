// Takes the tables of a web page apart: which text stands in which columns, and what stood before them.

export interface Cell {
  text: string;
  /** The first column it covers, and the one after its last. */
  from: number;
  to: number;
}
export interface Table {
  /** The end of the text before it, where its title may be. */
  before: string;
  rows: Cell[][];
}

const NAMED: Record<string, string> = { nbsp: " ", amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", mdash: "—", ndash: "–", minus: "−", rsquo: "’", lsquo: "‘", ldquo: "“", rdquo: "”" };

/** Characters that take no room, or stand for a space. */
const tidy = (text: string) => text.replace(/[\u200b-\u200f\ufeff\u00ad]/g, "").replace(/\s+/g, " ");

function decode(text: string): string {
  return text.replace(/&(?:#x([0-9a-f]{1,6})|#(\d{1,7})|([a-z]+));/gi, (whole, hex: string, number: string, name: string) => {
    if (name) return NAMED[name.toLowerCase()] ?? " ";
    const code = hex ? parseInt(hex, 16) : Number(number);
    // Windows' own dashes and quotes, which some releases give by their old numbers.
    if (code >= 145 && code <= 151) return "‘’“”•–—"[code - 145]!;
    return code > 0 && code <= 0x10ffff ? String.fromCodePoint(code) : whole;
  });
}

const TOKEN = /<(\/?)([a-z][a-z0-9]*)\b((?:"[^"]*"|'[^']*'|[^>"'])*)>|<[^>]*>|[^<]+|</gi;
/** These don't part words; every other tag does. */
const INLINE = new Set(["a", "b", "em", "font", "i", "span", "strong", "sub", "sup", "u"]);
const BEFORE = 400;

/** What is being read: a table's rows so far, with its open cell. A table within a cell has one of its own. */
interface Open extends Table {
  cell: Cell | null;
  /** Columns that a cell of an earlier row still covers, for so many rows more. */
  held: { from: number; to: number; rows: number }[];
}

const spanOf = (attributes: string, name: string) => Number(new RegExp(`${name}\\s*=\\s*["']?\\s*(\\d+)`, "i").exec(attributes)?.[1] ?? 1);

/** What a browser leaves out, and a cell's columns with it. Some releases have many such cells, in some rows only. */
const HIDDEN = /\bdisplay\s*:\s*none\b/i;

function openCell(table: Open, attributes: string) {
  if (HIDDEN.test(attributes)) return void (table.cell = { text: "", from: 0, to: 0 });
  const row = table.rows.at(-1) ?? table.rows[table.rows.push([]) - 1]!;
  let from = row.at(-1)?.to ?? 0;
  for (let held; (held = table.held.find((h) => h.from <= from && h.to > from)); ) from = held.to;
  const to = from + Math.min(Math.max(spanOf(attributes, "colspan"), 1), 200), rows = spanOf(attributes, "rowspan");
  table.cell = { text: "", from, to };
  row.push(table.cell);
  // It counts from the next row on, where `openRow` takes one off.
  if (rows > 1) table.held.push({ from, to, rows });
}

function openRow(table: Open) {
  table.held = table.held.flatMap((h) => (h.rows > 1 ? [{ ...h, rows: h.rows - 1 }] : []));
  table.rows.push([]);
}

/** The tables in the order they end; one inside another counts by itself. */
export function readTables(html: string): Table[] {
  const done: Table[] = [], open: Open[] = [];
  let before = "";
  const say = (text: string) => {
    const table = open.at(-1);
    if (table?.cell) table.cell.text += text;
    else if (!table) before = (before + text).slice(-4 * BEFORE);
  };
  const act: Record<string, (closing: boolean, attributes: string) => void> = {
    table(closing) {
      if (!closing) return void open.push({ before: tidy(before).slice(-BEFORE), rows: [], cell: null, held: [] });
      const table = open.pop();
      if (!table) return;
      if (!open.length) before = "";
      done.push({ before: table.before, rows: table.rows.map((row) => row.map((c) => ({ ...c, text: tidy(c.text).trim() }))) });
    },
    tr(closing) {
      const table = open.at(-1);
      if (!table) return;
      table.cell = null;
      if (!closing) openRow(table);
    },
    td(closing, attributes) {
      const table = open.at(-1);
      if (!table) return;
      if (closing) table.cell = null;
      else openCell(table, attributes);
    },
  };
  act.th = act.td!;
  for (const [token, slash, tag, attributes] of html.replace(/<!--[\s\S]*?-->|<(script|style|head)\b[\s\S]*?<\/\1\s*>/gi, " ").matchAll(TOKEN)) {
    const name = tag?.toLowerCase();
    if (!name) {
      if (!token.startsWith("<")) say(decode(token));
    } else if (Object.hasOwn(act, name)) act[name]!(slash === "/", attributes ?? "");
    else if (!INLINE.has(name)) say(" ");
  }
  return done;
}

/** A page's text without its tags. */
export const textOf = (html: string) => tidy(decode(html.replace(/<!--[\s\S]*?-->|<(script|style|head)\b[\s\S]*?<\/\1\s*>|<[^>]*>/gi, " ")));
