// Reads another source's ratings from a CSV or JSON file on this computer.
import { extname } from "node:path";

export const NUMBERS = ["months12", "months6", "months3", "earnings", "overall"] as const;
export const LETTERS = ["business", "industry", "buying"] as const;
export type NumberRating = (typeof NUMBERS)[number];
export type LetterRating = (typeof LETTERS)[number];
export type RatingName = NumberRating | LetterRating;
/** By rating, then by symbol. Only what the file has. */
export type Reference = Record<NumberRating, Map<string, number>> & Record<LetterRating, Map<string, string>>;

/** Column names understood without being told, in small letters without spaces and signs. */
const NAMES: Record<RatingName | "symbol", RegExp> = {
  symbol: /^(symbol|ticker)$/,
  months12: /^(months?12|(rs|strength|relativestrength)?12m(onths?)?|12months?strength|(strength|rs)12|rs|rsrating|strength|relativestrength)$/,
  months6: /^(months?6|(rs|strength|relativestrength)?6m(onths?)?|6months?strength|(strength|rs)6)$/,
  months3: /^(months?3|(rs|strength|relativestrength)?3m(onths?)?|3months?strength|(strength|rs)3)$/,
  earnings: /^(earnings|eps)(rating)?$/,
  overall: /^(overall|combined|composite|comp)(rating)?$/,
  business: /^(business|quality|businessquality)(rating|letter|grade)?$/,
  industry: /^(industry|group|industrygroup)(rating|letter|grade)?$/,
  buying: /^(buying|buyingselling|buysell|pressure)(rating|letter|grade)?$/,
};

const plain = (name: string) => name.toLowerCase().replace(/[^a-z0-9]/g, "");
/** Share classes are written BRK.B here, and elsewhere BRK-B or BRK/B. */
const symbolOf = (value: unknown) => String(value ?? "").trim().toUpperCase().replace(/[-/ ]/g, ".");

/** The cells of each line; a quoted one may hold commas, line ends and doubled quotes. */
export function parseCsv(text: string): string[][] {
  const body = text.replace(/^\uFEFF/, ""), head = body.slice(0, body.search(/[\r\n]|$/));
  const between = [",", ";", "\t"].reduce((a, b) => (head.split(b).length > head.split(a).length ? b : a));
  const rows: string[][] = [[]];
  const cell = new RegExp(`(?:"((?:[^"]|"")*)"|([^${between}\r\n]*))(${between}|\r?\n|$)`, "g");
  for (const [whole, quoted, bare, end] of body.matchAll(cell)) {
    if (!whole && !end) break;
    rows.at(-1)!.push(quoted === undefined ? bare!.trim() : quoted.replaceAll('""', '"').trim());
    if (end !== between) rows.push([]);
  }
  return rows.filter((row) => row.some(Boolean));
}

/** A list of objects, or an object by symbol, possibly inside another one. */
function rowsOfJson(data: unknown): Record<string, unknown>[] {
  if (Array.isArray(data)) return data as Record<string, unknown>[];
  const entries = Object.entries(data as Record<string, unknown>).filter(([, value]) => value && typeof value === "object");
  if (entries.length === 1) return rowsOfJson(entries[0]![1]);
  return entries.map(([symbol, value]) => ({ symbol, ...(value as object) }));
}

function rowsOfCsv(text: string): Record<string, unknown>[] {
  const [head = [], ...lines] = parseCsv(text);
  return lines.map((line) => Object.fromEntries(head.map((name, i) => [name, line[i]])));
}

function valueOf(rating: RatingName, value: unknown): number | string | null {
  const text = String(value ?? "").trim().toUpperCase().replace(/[−–]/g, "-");
  if ((NUMBERS as readonly string[]).includes(rating)) {
    const number = Number(text);
    return text && number >= 1 && number <= 99 ? number : null;
  }
  if (rating === "business") return /^[A-E][+-]?$/.test(text) ? text[0]! : null;
  return /^([A-D][+-]?|E)$/.test(text) ? text : null;
}

/** `told` says what a column is where its name doesn't: { "My column": "earnings" }. */
export function readReference(text: string, path: string, told: Readonly<Record<string, string>> = {}) {
  const rows = extname(path).toLowerCase() === ".json" ? rowsOfJson(JSON.parse(text)) : rowsOfCsv(text);
  const columns = [...new Set(rows.flatMap(Object.keys))];
  const known = Object.keys(NAMES) as (keyof typeof NAMES)[];
  const meaning = new Map(columns.map((column) => [column, told[column] ?? known.find((name) => NAMES[name].test(plain(column)))]));
  const columnOf = (name: string) => columns.find((column) => meaning.get(column) === name);
  const wrong = Object.entries(told).find(([column, name]) => !columns.includes(column) || !(known as string[]).includes(name));
  if (wrong) throw new Error(`--as ${wrong.join("=")}: the columns are ${columns.join(", ")}, and each can be one of ${known.join(", ")}`);
  const symbols = columnOf("symbol");
  if (!symbols) throw new Error(`No column for the symbol among ${columns.join(", ")}. Say which with --as "NAME=symbol"`);

  const reference = Object.fromEntries([...NUMBERS, ...LETTERS].map((name) => [name, new Map()])) as unknown as Reference;
  const notes: string[] = [];
  for (const name of [...NUMBERS, ...LETTERS]) {
    const column = columnOf(name);
    if (!column) { notes.push(`${name}: no column`); continue; }
    let unread = 0;
    for (const row of rows) {
      const value = valueOf(name, row[column]);
      if (value !== null) (reference[name] as Map<string, number | string>).set(symbolOf(row[symbols]), value);
      else if (!/^(|-+|—|n\/?a|null|undefined|none|nan)$/i.test(String(row[column] ?? "").trim())) unread++;
    }
    notes.push(`${name}: column "${column}", ${reference[name].size} stocks${unread ? `, ${unread} values not understood` : ""}`);
  }
  return { reference, notes, unused: columns.filter((column) => !meaning.get(column)) };
}
