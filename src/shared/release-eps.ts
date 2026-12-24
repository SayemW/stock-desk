// Reads a quarter's adjusted and official earnings per share, and those of the year before, from the
// tables of a results release. In doubt it gives no figure: a wrong pair moves a rating a lot.
import { readTables, textOf, type Cell, type Table } from "./html-tables.ts";
import { daysBetween } from "./periods.ts";
import { perShareOnly } from "./release-doubt.ts";
import { columnBasis, completed, isOf, isPerShare, kindByColumn, readHeading, rowKind, speaksOfAdjusted, speaksOfDistributable, type Heading, type RowKind } from "./release-periods.ts";
import { joined } from "./release-tables.ts";
import { pairInText } from "./release-text.ts";

export interface Pair {
  now: number | null;
  before: number | null;
}
export interface ReleaseEps {
  /** The quarter's last day, as the release names it; null where it names none. */
  end: string | null;
  adjusted: Pair;
  official: Pair;
  /** The row's own label where an adjusted figure was found, or why there is none. */
  how: string;
}
/** What is known of the quarter from elsewhere. */
export interface Expected {
  end: string;
  /** The official figures as they stood when the release came out. */
  official: Pair;
  /** The official figure is a year less its other quarters, and so can differ a little, or by a sold business. */
  derived?: boolean;
  /** How many months up to `end` are asked for, instead of the quarter: the fiscal year so far, or all of it. */
  months?: number;
  /** Which quarter of the company's fiscal year it is. */
  number?: number | null;
}

interface Figure extends RowKind {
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

const covers = (over: Cell, under: Cell) => over.from < under.to && over.to > under.from;
const filled = (row: readonly Cell[]) => row.filter((c) => c.text && !/^[$€£)%\s]+$/.test(c.text));
/** Words that only headings over columns have. */
const HEADS = /(?:\b|fy)20[1-4]\d\b|\bfy ?['’]?\d\d\b|\bmonths?\b|\bweeks?\b|\bquarter|\bqtr|\bq[1-4]\b|\b[1-4]q|\bgaap\b|\badjust|\breported\b|\byears?\b|\bchange\b|\bper\b.*\bshare\b|\beps\b|\bcurrency[- ]neutral\b|\bconstant[- ]currenc|^(?:low|high)\b|\d\/\d+\/\d|\b(?:jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*\.? \d/i;

/** The figures of a row, by the cell each is in. */
function valuesOf(cells: readonly Cell[]): { cell: Cell; value: number }[] {
  return cells.flatMap((cell, i) => {
    const value = amount(cell, cells[i + 1], cells[i - 1]);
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

/** Walks down one table, keeping the headings that hold for the rows below them. */
function figuresOf(table: Table, rowsBefore: number): Figure[] {
  if (isOfChanges(table)) return [];
  let heads: Cell[][] = [], above = "", reading = false, section: Section = null;
  const read = (values: ReturnType<typeof valuesOf>, own: string, row: number) => {
    const label = labelOf(own, above, values.every((v) => /\.\d\d(?!\d)/.test(v.cell.text)));
    if (own.endsWith(":")) above = own;
    return withoutParts(values.flatMap(({ cell, value }) => {
      const figure = figureAt(cell, label, { heads, before: table.before, section });
      return figure ? [{ ...figure, row, value: value * figure.unit }] : [];
    }));
  };
  return table.rows.flatMap((cells, index) => {
    const row = filled(cells), values = valuesOf(cells), first = row[0];
    if (!first) return [];
    if (values.length) {
      reading = true;
      return read(values, first.from < values[0]!.cell.from ? first.text : "", rowsBefore + index);
    }
    const is = meaningOf(row, reading);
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
  return heads.some((row) => row.some((c) => c.from > 0 && covers(c, cell) && /^20\d\d$/.test(c.text)) && row.some((c) => {
    const other = c.from > 0 && !covers(c, cell) ? readHeading(c.text) : null;
    return other?.number != null && other.year !== null;
  }));
}

/** What stands last before the table of whom or when it's for: "for the third quarter ended February 29". Other periods may be named before that. */
const closest = (before: string) => /.*\bfor the ((?:(?:full|fiscal|first|second|third|fourth) )*(?:quarter|year|(?:three|six|nine|twelve) months)\b[^(:.;]*)/is.exec(before)?.[1] ?? "";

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

function figureAt(cell: Cell, label: string, { heads, before, section }: Place): Omit<Figure, "row" | "value"> | null {
  const texts = (test: (c: Cell) => boolean) => heads.flatMap((row) => row.filter(test).map((c) => c.text));
  const over = texts((c) => c.from > 0 && covers(c, cell)), corner = texts((c) => c.from === 0 && (!covers(c, cell) || c.text.length > TITLE)).join(" ");
  // What stands over the whole table is its title.
  const titles = texts((c) => c.from === 0 && covers(c, cell) && c.text.length <= TITLE);
  const kind = rowKind(label) ?? kindByColumn(label, over), heading = readHeading(over.join(" ") + (isWholeYear(heads, cell) ? " full year" : ""));
  if (!kind || !heading || !readHeading(titles.join(" ")) || isBesidePerShare(heads, cell)) return null;
  // A long heading often names both bases, and then says nothing of a column.
  const named = columnBasis(over.filter((t) => t.length <= TITLE && !/reconcil/i.test(t)).join(" "));
  if (named === "neither" || (named === "official" && kind.basis === "adjusted")) return null;
  const whole = completed(heading, ...titles, corner, ...tooShort(heads, cell), closest(before.slice(-250)), before.slice(-250));
  if (over.some((t) => FISCAL_YEAR.test(t))) ofFiscalYear(whole, heading);
  return { ...asAdjusted(kind, label, named, section ?? sectionBasis(titles.join(" "))), heading: whole, unit: [label, ...over].some(inCents) ? 0.01 : 1 };
}

/** A row that says nothing of a basis has that of its column's heading, or else, `implied`, of a line above the rows. */
function asAdjusted(kind: RowKind, label: string, named: Section, line: Section): RowKind & { label: string; implied: boolean } {
  const implied = named === null && line === "adjusted" && kind.basis === "official" && !/\bgaap\b|\breported\b/i.test(label);
  if (kind.basis === "adjusted" || (named !== "adjusted" && !implied)) return { ...kind, label, implied };
  return { ...kind, basis: "adjusted", label: `Adjusted: ${label}`, implied };
}

const YEAR = 364.5, NEAR = 11;

/** Counts fiscal quarters named without a day. One without a number, as in "Fourth Quarter" over a table's "Fiscal 2026", has that of the newest with one. */
interface Latest { at: number; number: number }

/** Which side of the change a figure is on; `latest` is the newest fiscal quarter named without a day. */
function sideOf({ months, day, year, number }: Heading, { end, months: asked = 3 }: Expected, latest: Latest): keyof Pair | null {
  if (year === null || !isOf(months, asked)) return null;
  if (day === null) {
    const back = latest.at - (year * 4 + (number ?? latest.number));
    return back === 0 ? "now" : back === 4 ? "before" : null;
  }
  // The year before a leap day has none.
  const off = daysBetween(`${year}-${day.replace("02-29", "02-28")}`, end);
  return Math.abs(off) <= NEAR ? "now" : Math.abs(off - YEAR) <= NEAR ? "before" : null;
}

const near = (a: number, b: number) => Math.abs(a - b) < 0.0151;

/** The fiscal quarter the release is of, by its number: the one with the official EPS that's known, or the newest. */
function latestOf(figures: readonly Figure[], known: number | null, { months = 3, number: asked }: Expected): Latest {
  const named = figures.filter(({ heading: h }) => isOf(h.months, months) && h.day === null && h.year !== null);
  const numbered = named.filter((f) => f.heading.number).map(({ heading: h }) => h.year! * 4 + h.number!), number = numbered.length ? (Math.max(...numbered) - 1) % 4 + 1 : 0;
  // A quarter before can have the same figure by chance, so where the one that's asked for is there, none but its number will do.
  const right = months === 3 && asked != null && numbered.some((at) => (at - 1) % 4 + 1 === asked) ? named.filter((f) => f.heading.number === asked) : named;
  const best = prefer(right, (f) => f.basis === "official" && known !== null && near(f.value, known));
  return { at: Math.max(...best.map(({ heading: h }) => h.year! * 4 + (h.number ?? number))), number };
}

type Placed = Figure & { side: keyof Pair };
const NONE: Pair = { now: null, before: null };
const distinct = (values: readonly number[]) => [...new Set(values)];

/** Those the rest gives way to, if there are any. */
const prefer = <T>(list: readonly T[], test: (item: T) => boolean) => (list.some(test) ? list.filter(test) : [...list]);

/** What the figures say; one that lacks the year before is filled in by the rows it gave way to, if they agree on it. */
function agreed(all: readonly Placed[]): ReturnType<typeof agreedBest> {
  const best = agreedBest(all);
  if (!best || typeof best === "string" || best.pair.now === null || best.pair.before !== null) return best;
  const { now } = best.pair, rows = [...Map.groupBy(all.filter((f) => f.diluted !== false), (f) => f.row).values()];
  const full = agreedBest(rows.filter((row) => row.some((f) => f.side === "now" && f.value === now) && row.some((f) => f.side === "before")).flat());
  return full && typeof full !== "string" ? full : best;
}

/** The one pair the figures agree on; "several" if they don't, null without any. */
function agreedBest(all: readonly Placed[]): { pair: Pair; label: string } | string | null {
  let figures = prefer(prefer(all.filter((f) => f.diluted !== false), (f) => !f.implied), (f) => f.diluted === true);
  figures = prefer(prefer(figures, (f) => !f.narrower), (f) => !f.continuing);
  if (!figures.length) return null;
  const rows = [...Map.groupBy(figures, (f) => f.row).values()].flatMap((row) => {
    const side = (name: keyof Pair) => distinct(row.filter((f) => f.side === name).map((f) => f.value));
    const now = side("now"), before = side("before");
    return now.length === 1 && before.length === 1 ? [{ now: now[0]!, before: before[0]!, label: row[0]!.label }] : [];
  });
  const pairs = new Map(rows.map((r) => [`${r.now} ${r.before}`, r]));
  if (pairs.size > 1) return "several";
  const [pair] = pairs.values();
  const values = (name: keyof Pair) => distinct(figures.filter((f) => f.side === name).map((f) => f.value));
  const now = values("now"), before = values("before");
  if (pair) return now.length > 1 || before.length > 1 ? "several" : { pair: { now: pair.now, before: pair.before }, label: pair.label };
  if (now.length > 1 || before.length > 1) return "several";
  return { pair: { now: now[0] ?? null, before: before[0] ?? null }, label: figures[0]!.label };
}

/** Only a line above calls some rows adjusted; one with the official figure that's known is the official one all the same. */
function asOfficial(figures: Placed[], known: number | null): Placed[] {
  const same = new Set(figures.flatMap((f) => (f.implied && f.side === "now" && known !== null && near(f.value, known) ? [f.row] : [])));
  return figures.map((f) => (same.has(f.row) ? { ...f, basis: "official", implied: false } : f));
}

/** Whether any of the release's official figures is the one known; null if there's nothing to compare. */
function matches(figures: readonly Placed[], known: number | null): boolean | null {
  const now = figures.filter((f) => f.side === "now" && f.diluted !== false);
  if (known === null || !now.length) return null;
  return now.some((f) => near(f.value, known));
}

/** The column taken for the newest has the official figure known of the year before. */
function isYearOff(figures: readonly Placed[], { now, before }: Pair): boolean {
  const newest = figures.filter((f) => f.side === "now" && f.diluted !== false);
  return now !== null && before !== null && !near(now, before) && newest.some((f) => near(f.value, before)) && !newest.some((f) => near(f.value, now));
}

/** The official pair. Of several, as with and without a sold business, the one with the figure that's `known` is meant. */
function meant(official: readonly Placed[], known: number | null): Pair {
  const others = new Set(official.filter((f) => known !== null && f.side === "now" && !near(f.value, known)).map((f) => f.row));
  const found = agreed(official.filter((f) => !others.has(f.row)));
  return found && typeof found !== "string" ? found.pair : NONE;
}

/** Without a figure from SEC, the official one under a date in the release tells which of its undated columns is meant. */
function datedOfficial(figures: readonly Figure[], expected: Expected): number | null {
  const found = agreed(figures.flatMap((f): Placed[] => {
    const side = f.heading.day && f.basis === "official" && sideOf(f.heading, expected, { at: 0, number: 0 });
    return side ? [{ ...f, side }] : [];
  }));
  return found && typeof found !== "string" ? found.pair.now : null;
}

/** Reads one release, whose text is `html`. */
export function releaseEps(html: string, expected: Expected): ReleaseEps {
  let rows = 0;
  const figures = joined(readTables(html)).flatMap((table) => {
    const found = figuresOf(table, rows);
    rows += table.rows.length;
    return found;
  });
  const known = expected.official.now ?? datedOfficial(figures, expected);
  const latest = latestOf(figures, known, expected);
  const placed = asOfficial(figures.flatMap((f): Placed[] => { const side = sideOf(f.heading, expected, latest); return side ? [{ ...f, side }] : []; }), known);
  const official = placed.filter((f) => f.basis === "official"), adjusted = prefer(placed.filter((f) => f.basis === "adjusted"), (f) => f.heading.day !== null);
  const match = matches(official, known), ours = meant(official, match ? known : null), theirs = agreed(adjusted);
  const day = placed.find((f) => f.side === "now" && f.heading.day)?.heading;
  const found: Omit<ReleaseEps, "how"> = {
    end: day ? `${day.year}-${day.day}` : null, adjusted: NONE, official: ours,
  };
  if (!theirs && figures.every((f) => f.basis === "official")) {
    const none = figures.length ? "no adjusted EPS in its tables" : "no EPS in its tables", text = textOf(html);
    return fromText(text, found, expected.official) ?? { ...found, how: speaksOfDistributable(text) ? `${none} (distributable earnings only)` : none };
  }
  const undated = match === null && !adjusted.some((f) => isDated(f.heading, expected));
  const answer = perShareOnly(answerOf(theirs, match === false && (!expected.derived || isYearOff(official, expected.official)), undated), known);
  return typeof answer === "string" ? { ...found, how: answer } : { ...found, adjusted: answer.pair, how: labelled(answer, !match || expected.official.now === null) };
}

/** The row's label, after what the figure lacks. */
const labelled = ({ pair, label }: { pair: Pair; label: string }, unchecked: boolean) =>
  [unchecked ? "Unchecked" : "", pair.before === null ? "One side only" : "", label].filter(Boolean).join(": ");

/** What the text gives where the tables have nothing adjusted; null if it doesn't speak of it. */
function fromText(text: string, found: Omit<ReleaseEps, "how">, known: Pair): ReleaseEps | null {
  if (!speaksOfAdjusted(text)) return null;
  const read = perShareOnly(pairInText(text, known) ?? "not sure: it speaks of adjusted EPS but no row was found", known.now);
  if (typeof read === "string") return { ...found, how: read };
  return { ...found, official: known, adjusted: read.pair, how: `In the text: ${read.label.slice(-60)}` };
}

/** Whether a heading says by itself which quarter it is: by a day, or by the right number in about the right fiscal year. */
const isDated = ({ day, number, year }: Heading, { end, number: expected }: Expected) =>
  day !== null || (expected != null && number === expected && year !== null && Math.abs(year - Number(end.slice(0, 4))) <= 1);

/** The pair, or why it isn't to be trusted. */
function answerOf(theirs: ReturnType<typeof agreed>, differs: boolean, undated: boolean): Exclude<ReturnType<typeof agreed>, null> {
  if (!theirs) return "not sure: no adjusted EPS under a heading for the quarter";
  if (typeof theirs === "string") return `not sure: ${theirs} adjusted figures`;
  if (theirs.pair.now === null) return "not sure: adjusted EPS only for the year before";
  if (differs) return "not sure: its official EPS is not the one in SEC data";
  return undated ? "not sure: no date over the columns and no official EPS to check by" : theirs;
}
