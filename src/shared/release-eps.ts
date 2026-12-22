// Reads a quarter's adjusted and official earnings per share, and those of the year before, from the
// tables of a results release. In doubt it gives no figure: a wrong pair moves a rating a lot.
import { readTables, type Cell, type Table } from "./html-tables.ts";
import { daysBetween } from "./periods.ts";
import { columnBasis, completed, kindByColumn, readHeading, rowKind, speaksOfAdjusted, type Heading, type RowKind } from "./release-periods.ts";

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
}

interface Figure extends RowKind {
  row: number;
  label: string;
  value: number;
  heading: Heading;
  /** Only a line above says that it's adjusted, so a row that says so itself goes before it. */
  implied: boolean;
}

const AMOUNT = /^[^\d(]{0,4}\(?\s*[^\d(]{0,4}(\d{1,3}(?:,\d{3})*|\d*)\.(\d{1,4})\s*\)?\s*(?:\(\w\)|\*)*$/;
const MINUS = /^[^\d]*[-–—−(]/;

/** A figure with a decimal point; null for anything else, also a percentage. */
function amount(cell: Cell, next: Cell | undefined): number | null {
  const match = AMOUNT.exec(cell.text);
  if (!match || /^\)?\s*(?:%|pts|bps|x\b)/i.test(next?.text ?? "")) return null;
  const value = Number(`${match[1]!.replaceAll(",", "") || 0}.${match[2]}`);
  return MINUS.test(cell.text) ? -value : value;
}

const covers = (over: Cell, under: Cell) => over.from < under.to && over.to > under.from;
const filled = (row: readonly Cell[]) => row.filter((c) => c.text && !/^[$€£)%\s]+$/.test(c.text));
/** Words that only headings over columns have. */
const HEADS = /\b20[1-4]\d\b|\bmonths?\b|\bweeks?\b|\bquarter|\bq[1-4]\b|\b[1-4]q|\bgaap\b|\badjust|\breported\b|\byears?\b|\bchange\b|\bper\b.*\bshare\b|\beps\b|^(?:low|high)\b|\d\/\d+\/\d|\b(?:jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*\.? \d/i;

/** The figures of a row, by the cell each is in. */
function valuesOf(cells: readonly Cell[]): { cell: Cell; value: number }[] {
  return cells.flatMap((cell, i) => {
    const value = amount(cell, cells[i + 1]);
    return value === null ? [] : [{ cell, value }];
  });
}

/** Whether a row without figures is one of headings over the columns. */
function isHeading(row: readonly Cell[]): boolean {
  const over = row.filter((c) => c !== row[0] || c.from > 0 || c.to - c.from > 3);
  return over.some((c) => HEADS.test(c.text)) && !row.some((c) => /^\(?\d{1,3}(,\d{3})+\)?$/.test(c.text));
}

/** Walks down one table, keeping the headings that hold for the rows below them. */
function figuresOf(table: Table, rowsBefore: number): Figure[] {
  let heads: Cell[][] = [], above = "", reading = false, section: Section = null;
  return table.rows.flatMap((cells, index) => {
    const row = filled(cells), values = valuesOf(cells), first = row[0];
    if (!first) return [];
    if (values.length) {
      reading = true;
      const own = first.from < values[0]!.cell.from ? first.text : "", label = labelOf(own, above);
      if (own.endsWith(":")) above = own;
      return values.flatMap(({ cell, value }) => {
        const figure = figureAt(cell, label, { heads, before: table.before, section });
        return figure ? [{ ...figure, row: rowsBefore + index, value }] : [];
      });
    }
    if (isHeading(row)) {
      // A new set of headings begins after the figures under the last.
      heads = reading ? [row] : [...heads, row];
      reading = false;
      if (first.from === 0) section = sectionBasis(first.text);
    } else if (row.length === 1) section = sectionBasis(above = first.text);
    else reading = true;
    return [];
  });
}

/** Rows that say little without the line above them. */
const SHORT = /^(?:basic|dilut|assuming|gaap|non-?gaap|(?:as )?(?:reported|adjusted)|per (?:common |ordinary |diluted )?share|attributable|continuing)/i;

function labelOf(own: string, above: string): string {
  const whole = rowKind(own);
  if (whole && (whole.diluted !== null || !/dilut/i.test(above))) return own;
  const joined = `${above.replace(/:$/, "")} ${own}`.trim();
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

interface Place {
  heads: readonly Cell[][];
  before: string;
  section: Section;
}

function figureAt(cell: Cell, label: string, { heads, before, section }: Place): Omit<Figure, "row" | "value"> | null {
  const overIt = (c: Cell) => covers(c, cell) && (c.from > 0 || c.text.length <= TITLE);
  const over = heads.flatMap((row) => row.filter(overIt).map((c) => c.text));
  const text = over.join(" "), corner = heads.flatMap((row) => row.filter((c) => c.from === 0 && !overIt(c)).map((c) => c.text)).join(" ");
  const kind = rowKind(label) ?? kindByColumn(label, over);
  if (!kind) return null;
  const heading = readHeading(text);
  // A title over the whole table often names both bases, and then says nothing of a column.
  const named = columnBasis(over.filter((t) => t.length <= TITLE && !/reconcil/i.test(t)).join(" "));
  const implied = named === null && section === "adjusted" && kind.basis === "official" && !/\bgaap\b|\breported\b/i.test(label);
  const basis = implied ? "adjusted" : named;
  if (!heading || basis === "neither" || (basis === "official" && kind.basis === "adjusted")) return null;
  return { ...kind, implied, label: basis === "adjusted" && kind.basis === "official" ? `Adjusted: ${label}` : label, basis: basis === "adjusted" ? "adjusted" : kind.basis, heading: completed(heading, corner, before.slice(-250)) };
}

const YEAR = 364.5, NEAR = 11;

/** Which side of the change a figure is on; `latest` is the newest fiscal quarter named without a day. */
function sideOf({ length, day, year, number }: Heading, end: string, latest: number): keyof Pair | null {
  if (length !== "quarter" || year === null) return null;
  if (day === null) {
    const back = latest - (year * 4 + (number ?? 0));
    return back === 0 ? "now" : back === 4 ? "before" : null;
  }
  const off = daysBetween(`${year}-${day}`, end);
  return Math.abs(off) <= NEAR ? "now" : Math.abs(off - YEAR) <= NEAR ? "before" : null;
}

const near = (a: number, b: number) => Math.abs(a - b) < 0.0151;

/** The fiscal quarter the release is of, by its number: the one with the official EPS that's known, or the newest. */
function latestOf(figures: readonly Figure[], known: number | null): number {
  const named = figures.flatMap(({ heading: h, basis, value }) =>
    h.length === "quarter" && h.day === null && h.year !== null ? [{ at: h.year * 4 + (h.number ?? 0), same: basis === "official" && known !== null && near(value, known) }] : []);
  return Math.max(...prefer(named, (n) => n.same).map((n) => n.at));
}

type Placed = Figure & { side: keyof Pair };
const NONE: Pair = { now: null, before: null };
const distinct = (values: readonly number[]) => [...new Set(values)];

/** Those the rest gives way to, if there are any. */
const prefer = <T>(list: readonly T[], test: (item: T) => boolean) => (list.some(test) ? list.filter(test) : [...list]);

/** The one pair the figures agree on; "several" if they don't. */
function agreed(all: readonly Placed[]): { pair: Pair; label: string } | "several" | null {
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

/** Without a figure from SEC, the official one under a date in the release tells which of its undated columns is meant. */
function datedOfficial(figures: readonly Figure[], end: string): number | null {
  const found = agreed(figures.flatMap((f): Placed[] => {
    const side = f.heading.day && f.basis === "official" && sideOf(f.heading, end, 0);
    return side ? [{ ...f, side }] : [];
  }));
  return found && found !== "several" ? found.pair.now : null;
}

const plainText = (html: string) => html.replace(/<[^>]*>/g, " ").replace(/&(?:nbsp|#160|#xa0);/gi, " ").replace(/\s+/g, " ");

/** Reads one release, whose text is `html`. */
export function releaseEps(html: string, expected: Expected): ReleaseEps {
  let rows = 0;
  const figures = readTables(html).flatMap((table) => {
    const found = figuresOf(table, rows);
    rows += table.rows.length;
    return found;
  });
  const known = expected.official.now ?? datedOfficial(figures, expected.end);
  const latest = latestOf(figures, known);
  const placed = asOfficial(figures.flatMap((f): Placed[] => { const side = sideOf(f.heading, expected.end, latest); return side ? [{ ...f, side }] : []; }), known);
  const official = placed.filter((f) => f.basis === "official"), adjusted = prefer(placed.filter((f) => f.basis === "adjusted"), (f) => f.heading.day !== null);
  const match = matches(official, known);
  // Of several official figures, as with and without a sold business, SEC's is the one meant.
  const other = (f: Placed) => known !== null && match === true && f.side === "now" && !near(f.value, known);
  const others = new Set(official.filter(other).map((f) => f.row));
  const ours = agreed(official.filter((f) => !others.has(f.row))), theirs = agreed(adjusted);
  const day = placed.find((f) => f.side === "now" && f.heading.day)?.heading;
  const found: Omit<ReleaseEps, "how"> = {
    end: day ? `${day.year}-${day.day}` : null, adjusted: NONE,
    official: ours && ours !== "several" ? ours.pair : NONE,
  };
  if (!theirs && figures.every((f) => f.basis === "official") && speaksOfAdjusted(plainText(html))) return { ...found, how: "not sure: it speaks of adjusted EPS but no row was found" };
  const doubt = doubtOf(figures, theirs, match, adjusted.every((f) => f.heading.day === null));
  if (doubt || !theirs || theirs === "several") return { ...found, how: doubt ?? "no adjusted EPS" };
  return { ...found, adjusted: theirs.pair, how: labelled(theirs, match === null || expected.official.now === null) };
}

/** The row's label, after what the figure lacks. */
const labelled = ({ pair, label }: { pair: Pair; label: string }, unchecked: boolean) =>
  [unchecked ? "Unchecked" : "", pair.before === null ? "One side only" : "", label].filter(Boolean).join(": ");

function doubtOf(figures: readonly Figure[], theirs: ReturnType<typeof agreed>, match: boolean | null, undated: boolean): string | null {
  if (!theirs) return figures.some((f) => f.basis === "adjusted") ? "not sure: no adjusted EPS under a heading for the quarter" : figures.length ? "no adjusted EPS in its tables" : "no EPS in its tables";
  if (theirs === "several") return "not sure: several adjusted figures";
  if (theirs.pair.now === null) return "not sure: adjusted EPS only for the year before";
  if (match === false) return "not sure: its official EPS is not the one in SEC data";
  return undated && match === null ? "not sure: no date over the columns and no official EPS to check by" : null;
}
