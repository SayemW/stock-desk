// The earnings per share in the rows of a release's tables, each with what its label and the headings over it say.
import type { Cell, Table } from "./html-tables.ts";
import { columnBasis, completed, isPerShare, kindByColumn, readHeading, rowKind, type Heading, type RowKind } from "./release-periods.ts";

export interface Figure extends RowKind {
  /** What one of the figure is in dollars. */
  unit: number;
  row: number;
  label: string;
  value: number;
  heading: Heading;
  /** Only a line above says that it's adjusted, so a row that says so itself goes before it. */
  implied: boolean;
}

const AMOUNT = /^[^\d(]{0,4}\(?\s*[^\d(]{0,4}(\d{1,3}(?:,\d{3})*|\d*)\.(\d{1,4})\s*\)?\s*(?:\(\w\)|\*)*$/;
const MINUS = /^[^\d]*[-–—−(]/;

/** The bracket of a loss in the cell before the figure, as in "($" and "1.07". */
const OPENED = /^[$€£]?\s*\(\s*[$€£]?$/;

/** A figure with a decimal point; null for anything else, also a percentage. */
function amount(cell: Cell, next: Cell | undefined, last: Cell | undefined): number | null {
  const match = AMOUNT.exec(cell.text);
  if (!match || /^\)?\s*(?:%|pts|bps|x\b)/i.test(next?.text ?? "")) return null;
  const value = Number(`${match[1]!.replaceAll(",", "") || 0}.${match[2]}`);
  return MINUS.test(cell.text) || OPENED.test(last?.text ?? "") ? -value : value;
}

/** "$ —" is an amount of nothing; a dash without a currency may be a figure that isn't there. */
const isNought = (cell: Cell, last: Cell | undefined) => /^[$€£]\s*[—–-]$/.test(cell.text) || (/^[—–-]$/.test(cell.text) && /^[$€£]$/.test(last?.text ?? ""));

const covers = (over: Cell, under: Cell) => over.from < under.to && over.to > under.from;
const filled = (row: readonly Cell[]) => row.filter((c) => c.text && !/^[$€£)%\s]+$/.test(c.text));
/** Words that only headings over columns have. */
const HEADS = /(?:\b|fy)20[1-4]\d\b|\bfy ?['’]?\d\d\b|\bmonths?\b|\bweeks?\b|\bquarter|\bqtr|\bq[1-4]\b|\b[1-4]q|\bgaap\b|\badjust|\breported\b|\byears?\b|\bchange\b|\bper\b.*\bshare\b|\beps\b|\bcurrency[- ]neutral\b|\bconstant[- ]currenc|^(?:low|high)\b|\d\/\d+\/\d|\b(?:jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*\.? \d/i;

/** The figures of a row, by the cell each is in. */
function valuesOf(cells: readonly Cell[]): { cell: Cell; value: number }[] {
  return cells.flatMap((cell, i) => {
    const value = isNought(cell, cells[i - 1]) ? 0 : amount(cell, cells[i + 1], cells[i - 1]);
    return value === null ? [] : [{ cell, value }];
  });
}

/** "Three Months Ended September 30, 2026" in the corner, over columns that say which part of the company each is. */
function isPeriod(text: string): boolean {
  const heading = text.length <= TITLE ? readHeading(text) : null;
  return heading !== null && heading.length !== null && heading.day !== null && heading.year !== null;
}

/** Whether a row without figures is one of headings over the columns. */
function isHeading(row: readonly Cell[]): boolean {
  const over = row.filter((c) => c !== row[0] || c.from > 0 || c.to - c.from > 3);
  // Two short numbers, or dashes, beside a label are its figures.
  if (row.filter((c) => /^\(?\d{1,3}\)?$|^[—–-]$/.test(c.text)).length > 1 || row.some((c) => /^\(?\d{1,3}(,\d{3})+\)?$/.test(c.text))) return false;
  return over.some((c) => HEADS.test(c.text)) || (row.length > 1 && isPeriod(row[0]!.text));
}

/** Between headings, a row of single words over the columns, like "Per" over "Share", is one too. */
const isMoreHeading = (row: readonly Cell[]) => row[0]!.from > 0 && !row.some((c) => /\d/.test(c.text));

/** A title of what the table is about, or a line that names a sum and a figure per share alike. */
const TABLE_TITLE = /reconcil|measures|\bexcept\b|\bin (?:thousands|millions)\b|\b(?:income|earnings|loss)\b[^,;]* and [^,;]*\bper\b/i;
/** "Adjusted earnings per share" above rows like "Diluted": it names what they hold, and no period. */
function isLineAbove(row: readonly Cell[]): boolean {
  const heading = row.length === 1 && row[0]!.from === 0 && !TABLE_TITLE.test(row[0]!.text) && rowKind(row[0]!.text) ? readHeading(row[0]!.text) : null;
  return heading !== null && heading.length === null && heading.year === null && heading.day === null;
}

/** A line among the figures that says what the next ones are about, but no period: the headings over the columns still hold. */
function isLineBetween(row: readonly Cell[]): boolean {
  const heading = row.length === 1 && row[0]!.from === 0 ? readHeading(row[0]!.text) : null;
  return heading !== null && Object.values(heading).every((part) => part === null);
}

/** Such a line may stand in, and then only ends before the figures. */
const isBeside = (row: readonly Cell[], reach: number) => row.length === 1 && row[0]!.from > 0 && row[0]!.to <= reach && isLineBetween([{ ...row[0]!, from: 0 }]);

/**
 * The figures of a row by what stands before them. A second label can stand beside the first one's figures, or a single
 * one between those of the quarter and those of the year so far.
 */
function byLabel(row: readonly Cell[], values: ReturnType<typeof valuesOf>): { label: string; values: ReturnType<typeof valuesOf> }[] {
  const labels = row.filter((c) => rowKind(c.text) !== null || c === row[0]), first = values[0]!.cell.from;
  if (labels[0]!.from >= first) return labels.length > 1 ? [{ label: labels[1]!.text, values }] : [{ label: "", values }];
  return labels.map((label, i) => ({ label: label.text, values: values.filter(({ cell }) => cell.from >= label.from && cell.from < (labels[i + 1]?.from ?? Infinity)) })).filter((part) => part.values.length);
}

/** "($ thousands, except per share data)" alone in a row. */
const isUnits = (row: readonly Cell[]) => row.length === 1 && /^\W*(?:(?:dollars|amounts) )?(?:in )?(?:thousands|millions)\b/i.test(row[0]!.text);

/** What a row without figures is, below headings only or, `reading`, below figures too. */
function meaningOf(row: readonly Cell[], reading: boolean): "line" | "units" | "heading" | "more" | "label" {
  if (isLineAbove(row) || (reading && isLineBetween(row))) return "line";
  if (reading && isUnits(row)) return "units";
  if (isHeading(row)) return "heading";
  if (!reading && isMoreHeading(row)) return "more";
  return row.length === 1 ? "line" : "label";
}

/** Where a company gives the same for each of its parts, and the last column is what they come to, only that one counts. */
function withoutParts(figures: Figure[]): Figure[] {
  const last = figures.at(-1), parts = figures.slice(0, -1);
  if (!last || parts.length < 2) return figures;
  const alike = parts.every((f) => f.basis === last.basis && JSON.stringify(f.heading) === JSON.stringify(last.heading));
  const sum = parts.reduce((total, f) => total + f.value, 0);
  return alike && Math.abs(sum - last.value) < 0.006 * figures.length ? [last] : figures;
}

/** "(Selected percentage changes, unaudited)" over the whole table: its figures are no dollars, though nothing beside them says so. */
const isOfChanges = (table: Table) => table.rows.slice(0, 4).some((cells) => {
  const row = filled(cells);
  return row.length === 1 && row[0]!.from === 0 && row[0]!.text.length <= TITLE && /\b(?:percentage|percent|%) changes?\b/i.test(row[0]!.text);
});

/** "Reconciliation of fourth quarter guidance:" right before a table is of all that's in it; a sentence that ends there isn't. */
const isForecast = ({ before }: Table) => /\b(?:guidance|outlook|forecasts?|expectations)\b[^a-z.]*$/i.test(before.slice(-80));

/** A table that begins with the discontinued operations is of them alone: "Adjusted diluted earnings per share" at its end is what they add. */
const isOfDiscontinued = ({ rows }: Table) =>
  /^(?:\w+ )?discontinued operations\b/i.test(rows.map((cells) => filled(cells)[0]?.text ?? "").find((label) => /\b(?:operations|income|earnings|loss|profit|sales|revenues?)\b/i.test(label)) ?? "");

/** Under "Shares used in calculating:" the names of figures per share are over numbers of shares. */
const OF_SHARES = /^(?:weighted[- ]average )?(?:number of )?shares used\b/i;

/** Walks down one table, keeping the headings that hold for the rows below them. */
export function figuresOf(table: Table, rowsBefore: number): Figure[] {
  if (isOfChanges(table) || isForecast(table) || isOfDiscontinued(table)) return [];
  let heads: Cell[][] = [], above = "", reading = false, section: Section = null, reach = Infinity;
  const read = (values: ReturnType<typeof valuesOf>, own: string, row: number) => {
    const label = labelOf(own, above, values.every((v) => /\.\d\d(?!\d)/.test(v.cell.text)));
    if (own.endsWith(":")) above = own;
    if (OF_SHARES.test(above)) return [];
    return withoutParts(values.flatMap(({ cell, value }) => {
      const figure = figureAt(cell, label, { heads, before: table.before, section });
      // "Net income" under "Adjusted earnings per share" may be what the adjusting begins with, so a row that says it itself goes before.
      return figure ? [{ ...figure, implied: figure.implied || (label !== own && figure.basis === "adjusted" && rowKind(own)?.basis === "official"), row, value: value * figure.unit }] : [];
    }));
  };
  return table.rows.flatMap((cells, index) => {
    const row = filled(cells), values = valuesOf(cells), first = row[0];
    if (!first) return [];
    if (values.length) {
      reading = true;
      reach = Math.min(reach, values[0]!.cell.from);
      return byLabel(row, values).flatMap((part) => read(part.values, part.label, rowsBefore + index));
    }
    const is = reading && isBeside(row, reach) ? "line" : meaningOf(row, reading);
    if (is === "heading") {
      // A new set of headings begins after the figures under the last.
      heads = reading ? [row] : [...heads, row];
      reading = false;
    } else if (is === "more") heads.push(row);
    else if (is === "label") reading = true;
    if (is === "line") section = sectionBasis(above = first.text);
    else if (is === "heading" && first.from === 0) section = sectionBasis(first.text);
    return [];
  });
}

/** Rows that say little without the line above them. */
const SHORT = /^(?:basic|dilut|assuming|gaap|non-?gaap|(?:as )?(?:reported|adjusted)|per (?:common |ordinary |diluted )?share|attributable|continuing)/i;

/** What was earned as a whole: per share if the line above says so and the figures have cents. */
const WHOLE = /^net (?:income|earnings|loss|\(loss\))/i;

function labelOf(own: string, above: string, cents: boolean): string {
  const whole = rowKind(own);
  if (whole && (whole.diluted !== null || !/dilut/i.test(above))) return own;
  // "As reported" under "Adjusted earnings per share" is the figure that the adjusting begins with.
  const line = /^(?:as )?(?:reported|gaap)\b/i.test(own) ? above.replace(/\b(?:adjusted|non-?gaap)\b/gi, "") : above;
  const joined = `${line.replace(/:$/, "")} ${own}`.trim();
  if (TABLE_TITLE.test(above)) return own;
  if (cents && WHOLE.test(own) && /\bper\b[^.;]*\bshare/i.test(above) && rowKind(above)) return joined;
  return SHORT.test(own) && above.length < 160 && rowKind(joined) ? joined : own;
}

/** A longer line over the whole table is its title, and says nothing of a single column. */
const TITLE = 60;

type Section = Exclude<ReturnType<typeof columnBasis>, "neither">;
/** The basis of the rows below a line like "Adjusted non-GAAP results", which may be the corner of the headings. */
function sectionBasis(text: string): Section {
  const basis = text.length <= TITLE && !/reconcil|measures|ebitda|margin|cash flow/i.test(text) ? columnBasis(text) : null;
  return basis === "neither" ? null : basis;
}

/** Headings alone in their row that don't reach a column, but are meant for it too. */
const tooShort = (heads: readonly Cell[][], cell: Cell) =>
  heads.flatMap((row) => (row.length === 1 && row[0]!.from > 0 && !covers(row[0]!, cell) ? [row[0]!.text] : []));

/** "FY26" or "Fiscal 2026" alone over a column. */
const FISCAL_YEAR = /^(?:fy|fiscal(?: year)?) ?['’]?(?:20)?\d\d$/i;

/** `whole` is what is known of a column whose own `heading` names a fiscal year. */
function ofFiscalYear(whole: Heading, heading: Heading) {
  // A day named beside the table is of the calendar: the "November 30" of fiscal 2026 was in 2025.
  whole.day = heading.day;
  // Nothing around it says that it's only a part of the year.
  if (whole.length === null) Object.assign(whole, { length: "other", months: 12 });
}

/** Beside columns such as "4Q22" and "3Q22" a bare "2022" is the whole year. */
function isWholeYear(heads: readonly Cell[][], cell: Cell): boolean {
  if (heads.some((row) => row.some((c) => c.from > 0 && covers(c, cell) && readHeading(c.text)?.length === "quarter"))) return false;
  return heads.some((row) => row.some((c) => c.from > 0 && covers(c, cell) && /^20\d\d$/.test(c.text)) && row.some((c) => {
    const other = c.from > 0 && !covers(c, cell) ? readHeading(c.text) : null;
    return other?.number != null && other.year !== null;
  }));
}

/** What stands last before the table of whom or when it's for: "for the third quarter ended February 29". Other periods may be named before that. */
const closest = (before: string) => /.*\bfor the ((?:(?:full|fiscal|first|second|third|fourth) )*(?:quarter|year|(?:three|six|nine|twelve) months)\b[^(:.;]*)/is.exec(before)?.[1] ?? "";

/** "Third Quarter Comparative Results" as the last words before the table, whatever else was named before them. */
const titleOf = (before: string) => /\b(?:first|second|third|fourth) quarter\b(?:(?!\b(?:and|months?|year)\b)[^.:;]){0,40}$/i.exec(before.trimEnd())?.[0] ?? "";

const inCents = (text: string) => /\bcents\b/i.test(text) && !/\bdollars\b/i.test(text);

/** Beside columns headed "EPS" or "Per share" in the same row, one that isn't is of money, whatever the row's label names. */
const isBesidePerShare = (heads: readonly Cell[][], cell: Cell) => heads.some((row) => {
  const over = row.filter((c) => c.from > 0 && c.text.length <= TITLE), own = over.filter((c) => covers(c, cell));
  return own.length > 0 && !own.some((c) => isPerShare(c.text) || columnBasis(c.text)) && over.some((c) => isPerShare(c.text));
});

interface Place {
  heads: readonly Cell[][];
  before: string;
  section: Section;
}

/** "2025 (As Adjusted)" beside a bare "2026" is the year before by today's accounting rules, and the official figure. */
const isRecast = (cell: Cell, row: readonly Cell[]) => /^20\d\d ?\(as adjusted\)$/i.test(cell.text) && row.some((c) => /^20\d\d$/.test(c.text));

/** What the headings over a figure say of its basis, and apart from it a title alone over all the columns. */
function basisOver(heads: readonly Cell[][], cell: Cell): { named: ReturnType<typeof columnBasis>; title: Section } {
  // A long heading often names both bases, and then says nothing of a column.
  const over = heads.map((row) => ({ alone: row.length === 1, texts: row.filter((c) => c.from > 0 && covers(c, cell) && c.text.length <= TITLE && !/reconcil/i.test(c.text) && !isRecast(c, row)).map((c) => c.text) }));
  const basisIn = (rows: typeof over) => columnBasis(rows.flatMap((row) => row.texts).join(" "));
  // Below "Non-GAAP earnings per share" the rows may begin with the official figure.
  const isTitle = basisIn(over.filter((row) => row.alone)) === "adjusted" && basisIn(over.filter((row) => !row.alone)) === null;
  return isTitle ? { named: null, title: "adjusted" } : { named: basisIn(over), title: null };
}

function figureAt(cell: Cell, label: string, { heads, before, section }: Place): Omit<Figure, "row" | "value"> | null {
  const texts = (test: (c: Cell) => boolean) => heads.flatMap((row) => row.filter(test).map((c) => c.text));
  const over = texts((c) => c.from > 0 && covers(c, cell)), corner = texts((c) => c.from === 0 && (!covers(c, cell) || c.text.length > TITLE)).join(" ");
  // What stands over the whole table is its title.
  const titles = texts((c) => c.from === 0 && covers(c, cell) && c.text.length <= TITLE);
  const kind = rowKind(label) ?? kindByColumn(label, over), heading = readHeading(over.join(" ") + (isWholeYear(heads, cell) ? " full year" : ""));
  if (!kind || !heading || !readHeading(titles.join(" ")) || isBesidePerShare(heads, cell)) return null;
  const { named, title } = basisOver(heads, cell);
  if (named === "neither" || (named === "official" && kind.basis === "adjusted")) return null;
  const whole = completed(heading, ...titles, corner, ...tooShort(heads, cell), titleOf(before), closest(before.slice(-250)), before.slice(-250));
  if (over.some((t) => FISCAL_YEAR.test(t))) ofFiscalYear(whole, heading);
  const narrower = kind.narrower || over.some((t) => /\bex\b/i.test(t));
  return { ...asAdjusted({ ...kind, narrower }, label, named, section ?? title ?? sectionBasis(titles.join(" "))), heading: whole, unit: [label, ...over].some(inCents) ? 0.01 : 1 };
}

/** A row that says nothing of a basis has that of its column's heading, or else, `implied`, of a line above the rows. */
function asAdjusted(kind: RowKind, label: string, named: Section, line: Section): RowKind & { label: string; implied: boolean } {
  const implied = named === null && line === "adjusted" && kind.basis === "official" && !/\bgaap\b|\breported\b/i.test(label);
  if (kind.basis === "adjusted" || (named !== "adjusted" && !implied)) return { ...kind, label, implied };
  return { ...kind, basis: "adjusted", label: `Adjusted: ${label}`, implied };
}
