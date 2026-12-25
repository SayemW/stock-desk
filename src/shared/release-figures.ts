// A quarter's sales, profit and official earnings per share from the tables of its results release. A row is
// taken only if it has, for the same quarter a year before, the very figure that SEC's data has. That says at
// once that it is the right row, period and unit. Everything else stays without a figure.
import type { Cell, Table } from "./html-tables.ts";
import { daysBetween } from "./periods.ts";
import type { Pair } from "./release-eps.ts";
import { columnBasis, completed, readHeading, type Heading } from "./release-periods.ts";

export interface Figures { sales: number | null; profit: number | null; eps: number | null }
/** What is known from SEC's data. */
export interface YearBefore {
  /** About the last day of the quarter that's asked for. */
  end: string;
  figures: Figures;
  /** The earnings per share are a year less its other quarters, and so can differ by a cent. */
  derived?: boolean;
  /** The official pair that the reader of adjusted earnings has found anywhere in the release. */
  official?: Pair;
}
export interface Found extends Figures {
  /** The quarter's last day as the release has it; null where only a number names it. */
  end: string | null;
  /** Of what there's no figure: that no row fits, or that those that do disagree. */
  why: Partial<Record<keyof Figures, "no row" | "several">>;
  /** How exactly the release gives each, in dollars. */
  steps: Partial<Record<keyof Figures, number>>;
}

const LABEL: Record<keyof Figures, RegExp> = {
  sales: /\b(?:sales|revenues?|net interest income|income)(?![a-z])/i,
  profit: /\b(?:income|earnings|loss|profit)(?![a-z])/i,
  eps: /\bdilut|\bper\b[^.;]*\bshare|\beps\b/i,
};
/** Sums between or beside those that are meant, and figures of the company's own making. */
const NOT: Record<keyof Figures, RegExp> = {
  sales: /\bcosts?\b|\bexpenses?\b|\bmarketing\b|\bper\b[^.;]*\bshare|\bnet income\b|\btax(?:es)?\b|\bdeferred\b/i,
  profit: /\bper\b[^.;]*\bshare|\bbefore\b|\boperati(?:ng|ons)\b|\bcomprehensive\b|\btax(?:es)?\b|\bmargin\b|\b(?:interest|other) income\b|\bgross\b/i,
  eps: /\bbasic(?! and| &|\/)|\bdividend|\bweighted\b|\boutstanding\b/i,
};
const OWN = /\badjusted\b|\bnon-?\s?gaap\b|\bcore\b|\bnormali[sz]ed\b|\bpro forma\b|\bexcluding\b|\bcurrenc/i;

const AMOUNT = /^[$€£\s]*[-–—−(]?[$€£\s]*(\d{1,3}(?:,\d{3})+|\d+)?(\.\d+)?\s*\)?(?:\(\w\)|\*)*$/;

/** A figure and the step in which it's given: "847.2" is good to a tenth. */
interface Amount { value: number; step: number }
function amountOf(cell: Cell, next: Cell | undefined): Amount | null {
  const match = AMOUNT.exec(cell.text);
  if (!match || (!match[1] && !match[2]) || /^\)?\s*(?:%|pts|bps|x\b)/i.test(next?.text ?? "")) return null;
  const value = Number(`${match[1]?.replaceAll(",", "") ?? 0}${match[2] ?? ""}`);
  return { value: /^[^\d.]*[-–—−(]/.test(cell.text) ? -value : value, step: match[2] ? 10 ** (1 - match[2].length) : 1 };
}

const isYear = (text: string) => /^(?:fy)?20[1-4]\d$/i.test(text);
const covers = (over: Cell, under: Cell) => over.from < under.to && over.to > under.from;

const UNITS: [RegExp, number][] = [[/\bthousands\b|\(000/i, 1e3], [/\bmillions\b|\$mm\b/i, 1e6], [/\bbillions\b/i, 1e9]];
/**
 * What one is in dollars, by the words nearest to the figures. Where they name two units, the first is of the dollars:
 * "In millions, except number of shares, which are reflected in thousands".
 */
function unitOf(texts: readonly string[]): number {
  for (const text of texts) {
    const [first] = UNITS.flatMap(([words, unit]) => { const at = text.search(words); return at < 0 ? [] : [{ at, unit }]; }).toSorted((a, b) => a.at - b.at);
    if (first) return first.unit;
  }
  return 1;
}

export interface Row { label: string; above: string; unit: number; cells: { amount: Amount; heading: Heading; /** The words over its column. */ over: string }[] }

/** "Metric (per share)" in the corner is over all columns; "in thousands, except per share data" is no such word. */
const OF_ALL = /^(?:\w+ )?\(?per (?:diluted |common )*(?:share|unit)\)?$/i;
const wordsOver = (cell: Cell, heads: readonly Cell[][]) =>
  heads.flatMap((row) => row.filter((c) => (c.from > 0 ? covers(c, cell) : OF_ALL.test(c.text))).map((c) => c.text)).join(" ");

/** The heading over a cell, with what it lacks from beside and before the table; null for a change, or a figure of the company's own making. */
function headingOf(cell: Cell, heads: readonly Cell[][], before: string): Heading | null {
  const words = (test: (c: Cell) => boolean) => heads.flatMap((row) => row.filter(test).map((c) => c.text));
  const over = words((c) => c.from > 0 && covers(c, cell)), beside = words((c) => c.from === 0 || !covers(c, cell));
  const heading = readHeading(over.join(" ")), basis = columnBasis(over.join(" "));
  if (!heading || basis === "adjusted" || basis === "neither") return null;
  // Of what stands beside the column only what is alone in its row may be about it.
  const titles = heads.flatMap((row) => (row.length === 1 && beside.includes(row[0]!.text) ? [row[0]!.text] : []));
  const corner = heads.flatMap((row) => (row.length > 1 && row[0]!.from === 0 ? [row[0]!.text] : []));
  return completed(heading, ...titles, ...corner, before.slice(-250));
}

/** The figures of a row, without its label. A total often has none, and then its first figure stands under a heading. */
const amountsOf = (cells: readonly Cell[]) => cells.flatMap((cell, i) => {
  const amount = (i === 0 && cell.from === 0) || isYear(cell.text) ? null : amountOf(cell, cells[i + 1]);
  return amount ? [{ cell, amount }] : [];
});

/** Whether a row without figures says which period the columns are of. */
function isOfPeriod(cells: readonly Cell[]): boolean {
  const said = readHeading(cells.map((c) => c.text).join(" "));
  return said !== null && (said.length !== null || said.day !== null || said.year !== null);
}

/** Walks down a table: rows of headings, and rows of figures below them. */
export function rowsOf({ rows, before }: Table): Row[] {
  let heads: Cell[][] = [], above = "", reading = false;
  return rows.map((row) => row.filter((c) => c.text)).filter((cells) => cells.length).flatMap((cells): Row[] => {
    const amounts = amountsOf(cells), label = cells[0] === amounts[0]?.cell ? "" : cells[0]!.text;
    if (amounts.length) {
      reading = true;
      const unit = unitOf([...heads.flat().map((c) => c.text).reverse(), before.slice(-250)]);
      return [{ label, above, unit, cells: amounts.flatMap(({ cell, amount }) => { const heading = headingOf(cell, heads, before); return heading ? [{ amount, heading, over: wordsOver(cell, heads) }] : []; }) }];
    }
    if (isOfPeriod(cells) || (!reading && cells.some((c) => c.from > 0))) {
      heads = reading ? [cells] : [...heads, cells];
      reading = false;
    } else if (cells.length === 1) {
      above = label;
      if (!reading) heads.push(cells);
    }
    return [];
  });
}

const YEAR = 364.5, NEAR = 11;

/** Which of the two quarters a column is of. `latest` counts the quarters that only a number names. */
export function sideOf({ months, day, year, number }: Heading, end: string, latest: number, asked = 3): "now" | "before" | null {
  if (months !== asked || year === null) return null;
  // "Nine months 2026"
  if (day === null && number === null && asked !== 3) return ({ 0: "now", 1: "before" } as const)[Number(end.slice(0, 4)) - year] ?? null;
  if (day === null) return number === null ? null : ({ 0: "now", 4: "before" } as const)[latest - (year * 4 + number)] ?? null;
  const off = daysBetween(`${year}-${day.replace("02-29", "02-28")}`, end);
  return Math.abs(off) <= NEAR ? "now" : Math.abs(off - YEAR) <= NEAR ? "before" : null;
}

/** The earnings per share often stand in a table of their own, which the other reader has seen. */
function officialMatch({ official, figures: { eps }, derived }: YearBefore): Match[] {
  if (!official || official.now === null || official.before === null || eps === null) return [];
  return Math.abs(official.before - eps) <= (derived ? 0.0151 : 0.00501) ? [{ value: official.now, step: 0.01, end: null }] : [];
}

/**
 * A small figure of the year before proves little: a profit of 1.2M fits any row with a 1 in a table in millions.
 * So it has to be at least this many of the steps that the row is given in.
 */
const TELLING = 20;

/** Whether it's a figure of the company's own making. */
export const isOwn = (row: Row) => OWN.test(`${row.above} ${row.label}`);

interface Match { value: number; step: number; end: string | null }

/** Whether a row is named as the figure is. */
export const isNamed = (row: Row, what: keyof Figures) => LABEL[what].test(what === "eps" ? `${row.above} ${row.label}` : row.label) && !NOT[what].test(row.label);

/** What a row says of the quarter, if its figure of the year before is the known one. */
function matchOf(row: Row, what: keyof Figures, { end, figures, derived }: YearBefore, latest: number): Match | null {
  const known = figures[what];
  if (known === null || isOwn(row)) return null;
  const unit = what === "eps" ? 1 : row.unit, sides = row.cells.map((c) => ({ ...c, side: sideOf(c.heading, end, latest) }));
  const [now, ...others] = sides.filter((c) => c.side === "now"), before = sides.filter((c) => c.side === "before");
  if (!now || others.some((c) => c.amount.value !== now.amount.value)) return null;
  if (what === "eps" && now.amount.step === 1) return null;
  const room = (c: typeof now) => (what === "eps" && derived ? 0.0151 : 0.501 * c.amount.step * unit);
  const isTelling = (c: typeof now) => what === "eps" || Math.abs(known) >= TELLING * c.amount.step * unit;
  if (!before.length || !before.every((c) => isTelling(c) && Math.abs(c.amount.value * unit - known) <= room(c))) return null;
  const { day, year } = now.heading;
  return { value: now.amount.value * unit, step: now.amount.step * unit, end: day && year ? `${year}-${day}` : null };
}

/** The most exact of the rows that fit, if all the others say the same as far as they go. */
function agreed(matches: readonly Match[]): Match | "no row" | "several" {
  const [best, ...others] = matches.toSorted((a, b) => a.step - b.step);
  if (!best) return "no row";
  return others.every((m) => Math.abs(m.value - best.value) <= 0.501 * m.step) ? best : "several";
}

/**
 * What was all of last year's may be a part of this year's: product sales, once there are others too. Its row fits,
 * and that of the total does as well, but may be named just "Total". So a row of any name may speak against.
 */
const isAgainst = (best: Match, any: readonly Match[]) => any.some((m) => Math.abs(m.value - best.value) > 0.501 * Math.max(m.step, best.step));

/** The newest of the quarters that only a number names, counted from the year 0. */
export const latestNumber = (rows: readonly Row[]) =>
  Math.max(...rows.flatMap((r) => r.cells.flatMap(({ heading: h }) => (h.months === 3 && h.day === null && h.year !== null && h.number !== null ? [h.year * 4 + h.number] : []))));

const OUTSIDE = /(?=.*\b(?:income|earnings|loss|profit)(?![a-z]))(?=.*(?:\bnon-?\s?controlling|\bminority))/i;

/**
 * Whether others than the shareholders have a part of this profit that they didn't have a year before, as after a
 * listing of the "Up-C" kind. The profit of the whole and the shareholders' were the same then, so nothing tells which row is meant.
 */
const hasNewOwners = (rows: readonly Row[], { end }: YearBefore, latest: number, profit: number) => rows.some((row) => {
  const part = (side: "now" | "before") => Math.max(0, ...row.cells.filter((c) => sideOf(c.heading, end, latest) === side).map((c) => Math.abs(c.amount.value * row.unit)));
  return OUTSIDE.test(row.label) && part("now") >= 0.01 * Math.abs(profit) && part("before") === 0;
});

export function figuresIn(tables: readonly Table[], known: YearBefore): Found {
  const rows = tables.flatMap(rowsOf);
  const latest = latestNumber(rows);
  const found: Found = { end: null, sales: null, profit: null, eps: null, why: {}, steps: {} };
  for (const what of ["sales", "profit", "eps"] as const) {
    const fitting = rows.flatMap((row) => { const match = matchOf(row, what, known, latest); return match ? [{ row, match }] : []; });
    const matches = fitting.flatMap(({ row, match }) => (isNamed(row, what) ? [match] : [])), others = what === "eps" ? officialMatch(known) : [];
    // Earnings of some cents are common, so there the other reader has to have found them.
    const isTelling = what !== "eps" || others.length > 0 || Math.abs(known.figures.eps ?? 0) >= TELLING * 0.01;
    const best = agreed(isTelling ? [...matches, ...others] : []);
    // Basic earnings, beside the diluted ones, are often the same in one year and not in the other.
    const isOpen = typeof best !== "string" && what !== "eps" && (isAgainst(best, fitting.map((f) => f.match)) || (what === "profit" && hasNewOwners(rows, known, latest, best.value)));
    const one = isOpen ? "several" : best;
    if (typeof one === "string") found.why[what] = one;
    else {
      found[what] = one.value;
      found.steps[what] = one.step;
      found.end ??= one.end;
    }
  }
  return found;
}
