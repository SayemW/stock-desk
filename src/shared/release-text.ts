// Some releases are pictures of pages with their text behind them, and no tables. A row of figures can
// still be read from that text, if the official earnings per share in it show which figure is of when.
import { placesUnder } from "./release-columns.ts";
import { rowKind } from "./release-periods.ts";

interface Row {
  label: string;
  values: number[];
  /** What stands before its figures. */
  before: string;
  /** How many words of the text do. */
  from: number;
}
interface Known {
  now: number | null;
  before: number | null;
}

const AMOUNT = /^\$?(\()?\$?(\d{1,3}\.\d\d)\)?$/;
/** What stands between the figures of a row: whole numbers, percentages, dashes and marks. */
const BETWEEN = /^(?:[$%*()—–-]+|n\/?[am]|\(?\d[\d,.]*\)?%?\)?|\(?\d+\)?(?:bps|x))$/i;
/** Of those, the ones that belong to a label and don't end it: a dash, and the mark of a footnote. */
const IN_LABEL = /^(?:[()*—–-]+|\(\d\))$/;
/** Between two figures: "$5.25 - $5.75" is what the company hopes for, not what it earned. */
const RANGE = /^(?:[-–]|to)$/i;
/** The longest label, in words. */
const WORDS = 18;
/** How many words before a row's figures are looked at for what they're of. */
const AHEAD = 100;

const wordsIn = (text: string) => text.replace(/\(\s+/g, "(").replace(/\s+\)/g, ")").split(/\s+/);

const DASH = /^[—–-]$/;
/** What stood before a row's own name: headings over the columns, or what the whole table is about. */
const HEADING = /^(?:.*% )?change\s+(?!in\b|of\b)|^.*\breconciliations? of\b.*?\bper (?:diluted )?share (?=.*\bper\b.*\bshare\b)/i;

/** The values, and whether they are the ends of ranges. */
function figuresIn(words: readonly string[]): { values: number[]; isRange: boolean } {
  const amounts = words.map((word) => AMOUNT.exec(word));
  return {
    values: amounts.flatMap((a) => (a ? [Number(a[2]) * (a[1] ? -1 : 1)] : [])),
    isRange: words.some((word, i) => RANGE.test(word) && amounts[i - 1] && amounts[i + 1]),
  };
}

/** The labels in a text with the figures that follow each. Any figure ends a label, so that a row of whole numbers isn't part of the next. */
export function rowsOf(text: string): Row[] {
  const rows: Row[] = [], all = [...wordsIn(text), "end"];
  let words: string[] = [], figures: string[] = [], ended = false;
  for (const [i, word] of all.entries()) {
    // A row of dashes alone is a row too; a single one belongs to a name.
    ended ||= DASH.test(word) && DASH.test(all[i + 1]!);
    if (AMOUNT.test(word) || BETWEEN.test(word) || (ended && RANGE.test(word) && AMOUNT.test(all[i + 1]!))) {
      ended ||= !IN_LABEL.test(word);
      figures.push(word);
      continue;
    }
    if (ended) {
      const { values, isRange } = figuresIn(figures), from = i - figures.length;
      if (values.length && !isRange) rows.push({ label: words.slice(-WORDS).join(" ").replace(HEADING, ""), values, before: all.slice(Math.max(0, from - AHEAD), from).join(" "), from });
      words = [];
      figures = [];
      ended = false;
    }
    words.push(word);
  }
  return rows;
}

const same = (a: number, b: number) => Math.abs(a - b) < 0.0051;

/** Where a figure stands in a row, if it's there just once: else nothing tells which place is meant. */
const placeOf = (values: readonly number[], figure: number) => (values.filter((v) => same(v, figure)).length === 1 ? values.findIndex((v) => same(v, figure)) : -1);

/** What the company hopes for, and what says that the figures after it are of a period again. */
const HOPED = /\b(?:guidance|outlook)\b|\blow high\b/gi, EARNED = /\bmonths\b|\b(?:quarters?|years?) ended\b|\bq[1-4]\b|\b[1-4]q/gi;
const lastOf = (text: string, words: RegExp) => [...text.matchAll(words)].at(-1)?.index ?? -1;
const isHoped = (before: string) => lastOf(before, HOPED) > lastOf(before, EARNED);

/** What stands right before the figures says of which shares they are: "Adjusted diluted figures … per share: Basic". */
const OF_BASIC = /(?<!\b(?:and|or)\s|[&/]\s?)\bbasic\W*(?:\(\d\))?$/i;
const isOfBasic = (label: string, kind: Kind) => kind.diluted === false || OF_BASIC.test(label);

type Kind = NonNullable<ReturnType<typeof rowKind>>;
type Placed = Row & { at: number };
type Meant = Placed & { kind: Kind };

/** The most rows between the two: what lies between them are the items that lead from one to the other. */
const FURTHEST = 25;

/**
 * Whether an official row next to `row` has both known figures, and where. One further away doesn't count: the
 * nearest is of the same table, and has others if that is of the year so far, or of what the company hopes for.
 */
function placesBeside(row: Placed, officials: readonly Placed[], now: number, before: number): { at: number; then: number }[] {
  const off = (r: Placed) => Math.abs(r.at - row.at), nearest = Math.min(...officials.map(off));
  return officials.filter((r) => off(r) === nearest && nearest <= FURTHEST && r.values.length === row.values.length).flatMap(({ values }) => {
    const at = placeOf(values, now), then = placeOf(values, before);
    return at >= 0 && then >= 0 ? [{ at, then }] : [];
  });
}

/** The rows that `kindOf` knows by their names, each with the pair in the same places as `known` has in the official row beside it. */
export function besideOfficial<K>(text: string, { now, before }: Known, kindOf: (label: string) => K | null): { kind: K; now: number; before: number; label: string }[] {
  if (now === null || before === null || same(now, before)) return [];
  const rows = rowsOf(text).map((row, at): Placed => ({ ...row, at }));
  const officials = rows.filter((r) => { const kind = rowKind(r.label); return kind?.basis === "official" && kind.diluted !== false; });
  return rows.filter((r) => !isHoped(r.before)).flatMap((row) => {
    const kind = kindOf(row.label);
    return kind === null ? [] : placesBeside(row, officials, now, before).map(({ at, then }) => ({ kind, now: row.values[at]!, before: row.values[then]!, label: row.label }));
  });
}

/** The adjusted pair in the same places of its row as `known` has in the official one's; null unless there's just one. */
export function pairInText(text: string, known: Known): { pair: { now: number; before: number }; label: string } | null {
  const { now, before } = known;
  if (now === null || before === null || same(now, before)) return null;
  const rows = rowsOf(text).flatMap((row, at): Meant[] => { const kind = rowKind(row.label); return kind && !isOfBasic(row.label, kind) ? [{ ...row, kind, at }] : []; });
  const officials = rows.filter((r) => r.kind.basis === "official");
  const found = rows.filter((r) => r.kind.basis === "adjusted" && !isHoped(r.before)).flatMap((row) => placesBeside(row, officials, now, before).flatMap(({ at, then }) => {
    const pair = { now: row.values[at]!, before: row.values[then]! };
    return same(pair.now, now) && same(pair.before, before) ? [] : [{ pair, label: row.label, narrower: row.kind.narrower, ofFunds: row.kind.ofFunds }];
  }));
  // One that names what it leaves out, or is called comparable, counts only where there's no plain one, as in the tables.
  const called = found.some((f) => !f.ofFunds) ? found.filter((f) => !f.ofFunds) : found, plain = called.filter((f) => !f.narrower), best = plain.length ? plain : called;
  const pairs = new Set(best.map(({ pair }) => `${pair.now} ${pair.before}`));
  return pairs.size === 1 ? { pair: best[0]!.pair, label: best[0]!.label } : null;
}

/** The words before a row that its headings are looked for in. */
const OVER = 600;

/** The adjusted pair by the headings over its row, where no official figure tells the places; null unless all rows that have both agree. */
export function pairUnder(text: string, asked: Parameters<typeof placesUnder>[2]): { pair: { now: number; before: number }; label: string } | null {
  const words = wordsIn(text);
  const found = rowsOf(text).flatMap((row) => {
    const kind = rowKind(row.label);
    if (kind?.basis !== "adjusted" || isOfBasic(row.label, kind) || isHoped(row.before)) return [];
    const places = placesUnder(words.slice(Math.max(0, row.from - OVER), row.from).join(" "), row.values.length, asked);
    return places ? [{ pair: { now: row.values[places.at]!, before: row.values[places.then]! }, label: row.label, narrower: kind.narrower, ofFunds: kind.ofFunds }] : [];
  });
  const called = found.some((f) => !f.ofFunds) ? found.filter((f) => !f.ofFunds) : found, plain = called.filter((f) => !f.narrower), best = plain.length ? plain : called, pairs = new Set(best.map(({ pair }) => `${pair.now} ${pair.before}`));
  return pairs.size === 1 ? { pair: best[0]!.pair, label: best[0]!.label } : null;
}
