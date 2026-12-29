// Reads a quarter's adjusted and official earnings per share, and those of the year before, from the
// tables of a results release. In doubt it gives no figure: a wrong pair moves a rating a lot.
import { readTables, textOf } from "./html-tables.ts";
import { daysBetween } from "./periods.ts";
import { perShareOnly } from "./release-doubt.ts";
import { isOf, isOfFunds, mayEndOn, rowKind, shortened, speaksOfAdjusted, speaksOfDistributable, speaksOfFunds, type Heading } from "./release-periods.ts";
import { figuresOf, type Figure } from "./release-rows.ts";
import { joined } from "./release-tables.ts";
import { sentenceIn, type Said } from "./release-prose.ts";
import { pairInText, pairUnder } from "./release-text.ts";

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
function latestOf(figures: readonly Figure[], known: number | null, expected: Expected): Latest {
  const named = figures.filter(({ heading: h }) => isOf(h.months, expected.months ?? 3) && h.day === null && h.year !== null);
  const numbered = named.filter((f) => f.heading.number).map(({ heading: h }) => h.year! * 4 + h.number!), number = numbered.length ? (Math.max(...numbered) - 1) % 4 + 1 : 0;
  // A table of the year before alone names no newer one.
  const best = prefer(named.filter((f) => mayEndOn(f.heading, expected)), (f) => f.basis === "official" && known !== null && near(f.value, known));
  return { at: Math.max(...best.map(({ heading: h }) => h.year! * 4 + (h.number ?? number))), number };
}

type Placed = Figure & { side: keyof Pair; /** Which of the release's tables it is in. */ table?: number };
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
  let figures = prefer(prefer(prefer(all.filter((f) => f.diluted !== false), (f) => !f.ofFunds), (f) => !f.implied), (f) => f.diluted === true);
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

/** Where tables disagree, as one of what goes on and one of everything, those count that begin with the official figure that's known. */
function agreedOrBeside(adjusted: readonly Placed[], official: readonly Placed[], known: number | null): ReturnType<typeof agreed> {
  const found = agreed(adjusted);
  if (typeof found !== "string" || known === null) return found;
  const beside = new Set(official.filter((f) => f.side === "now" && near(f.value, known)).map((f) => f.table)), rest = adjusted.filter((f) => beside.has(f.table));
  return rest.length && rest.length < adjusted.length ? agreed(rest) : found;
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

/** Whether official figures without the one known make the adjusted ones doubtful. */
const isOther = (official: readonly Placed[], adjusted: readonly Placed[], expected: Expected) =>
  !(expected.derived || isDatedByDay(adjusted, official)) || isYearOff(official, expected.official);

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
  const text = textOf(html);
  return besideText(fromTables(html, text, expected), sentenceIn(text, expected.official.now, expected.months), expected.official);
}

function fromTables(html: string, text: string, expected: Expected): ReleaseEps {
  let rows = 0;
  const tables = readTables(html), figures = joined(tables).flatMap((table, index) => {
    const found = figuresOf(table, rows).map((f) => ({ ...f, table: index }));
    rows += table.rows.length;
    return found;
  });
  const known = expected.official.now ?? datedOfficial(figures, expected);
  const latest = latestOf(figures, known, expected);
  const placed = asOfficial(figures.flatMap((f): Placed[] => { const side = sideOf(f.heading, expected, latest); return side ? [{ ...f, side }] : []; }), known);
  const official = placed.filter((f) => f.basis === "official"), adjusted = prefer(placed.filter((f) => f.basis === "adjusted"), (f) => f.heading.day !== null);
  const match = matches(official, known), ours = meant(official, match ? known : null), theirs = agreedOrBeside(adjusted, official, known);
  const day = placed.find((f) => f.side === "now" && f.heading.day)?.heading;
  const found: Omit<ReleaseEps, "how"> = {
    end: day ? `${day.year}-${day.day}` : null, adjusted: NONE, official: ours,
  };
  if (!theirs && figures.every((f) => f.basis === "official")) {
    const none = figures.length ? "no adjusted EPS in its tables" : "no EPS in its tables";
    return fromText(text, found, expected, hasRowOfEps(tables)) ?? { ...found, how: speaksOfDistributable(text) ? `${none} (distributable earnings only)` : none };
  }
  const undated = match === null && !adjusted.some((f) => isDated(f.heading, expected));
  const answer = perShareOnly(answerOf(theirs, match === false && isOther(official, adjusted, expected), undated), known);
  return typeof answer === "string" ? { ...found, how: answer } : { ...found, adjusted: answer.pair, how: labelled(answer, !match || expected.official.now === null) };
}

/** Whether a day stands over every figure of the quarter: then it's of that quarter, though SEC has another official figure, as of what goes on. */
const isDatedByDay = (...lists: (readonly Placed[])[]) => lists.every((list) => {
  const now = list.filter((f) => f.side === "now" && f.diluted !== false);
  return now.length > 0 && now.every((f) => f.heading.day !== null);
});

type Reading = { pair: Pair; label: string };
/** How it was read where only a sentence has it. */
const SENTENCE = "In the text: One side only: a sentence";
/** What slides give by the headings over a row, and where a sentence of the release says the same figure. */
const BY_HEADINGS = "In the text: by its headings: ", SAID_TOO = "In the text: by its headings and a sentence: ";
export const isSaidToo = (how: string) => how.startsWith(SAID_TOO);

export const isSentence = (how: string) => how.startsWith(SENTENCE);

/** What the tables give, or a sentence of the release where they leave it open; where the two differ, neither is sure. */
function besideText(answer: ReleaseEps, said: Said | null, official: Pair): ReleaseEps {
  const { now } = answer.adjusted;
  if (said === null) return answer;
  if (now !== null && Math.abs(now - said.value) < 0.0051) return answer.how.startsWith(BY_HEADINGS) ? { ...answer, how: answer.how.replace(BY_HEADINGS, SAID_TOO) } : answer;
  // One of the names of managers of funds gives way to what the release itself calls adjusted.
  const givesWay = now !== null && isOfFunds(answer.how);
  if (now !== null && !givesWay) return { ...answer, adjusted: NONE, how: "not sure: its text gives another adjusted figure than its tables" };
  return givesWay || answer.how.startsWith("not sure") ? { ...answer, official, adjusted: { now: said.value, before: null }, how: `${SENTENCE}: ${shortened(said.words)}` } : answer;
}

/** The row's label, after what the figure lacks. */
const labelled = ({ pair, label }: Reading, unchecked: boolean) =>
  [unchecked ? "Unchecked" : "", pair.before === null ? "One side only" : "", label].filter(Boolean).join(": ");

/** Whether a table names earnings per share in a row: then it was left out for a reason, as what's hoped for, and the text around it isn't read by its headings. */
const hasRowOfEps = (tables: ReturnType<typeof readTables>) => tables.some(({ rows }) => rows.some((row) => row.some((cell) => rowKind(cell.text)?.basis === "adjusted")));

/** What the text gives where the tables have nothing adjusted; null if it doesn't speak of it. */
function fromText(text: string, found: Omit<ReleaseEps, "how">, expected: Expected, inTables: boolean): ReleaseEps | null {
  const { official: known } = expected, isCalledSo = speaksOfAdjusted(text), isSpokenOf = isCalledSo || speaksOfFunds(text);
  const placed = isSpokenOf ? pairInText(text, known) : null, inText = placed ?? (isSpokenOf && !inTables ? pairUnder(text, expected) : null);
  if (!isCalledSo && !inText) return null;
  const read = perShareOnly(inText ?? "not sure: it speaks of adjusted EPS but no row was found", known.now);
  if (typeof read === "string") return { ...found, how: read };
  return { ...found, official: known, adjusted: read.pair, how: `${placed ? "In the text: " : BY_HEADINGS}${shortened(read.label)}` };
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
