// Where no table has them, a release may still say it in a sentence: "EPS was $1.06, and adjusted EPS was $1.56".
// The official figure that's known, right before the adjusted one, tells that it's of the quarter asked for.
import { rowKind, speaksOfAdjusted } from "./release-periods.ts";

/** Names of earnings per share, with whatever a company puts behind them: marks of footnotes, "(non-GAAP)", whose they are. */
const EPS = "(?:eps|(?:net )?(?:earnings|income|loss|\\(loss\\)|results?)[^.;:$•]{0,60}?\\bper (?:(?:common|ordinary|diluted|basic) )*share)";
const SAID = new RegExp(`\\b${EPS}(?:[^.;:$•]|\\.(?!\\s)){0,90}?(-?\\$ ?\\(?|\\(\\$ ?)(\\d{1,3}\\.\\d\\d)(?!\\d)`, "gi");
/** How far apart the two may stand. */
const APART = 260;
const HOPED = /\bbetween [-$( ]*$|\b(?:expect\w*|guidance|outlook|forecast\w*|anticipat\w*|range\w*|target\w*|midpoint)\b/i;
/** Right behind the figure the other end of a range, or the next figure of a row: then it's no sentence. A footnote's mark is a digit alone. */
const MORE = /^\)?\s*(?:(?:[-–—]|to\b|\/)\s*[-($]*\d|-?\(?\$|[-(]?\d[\d,]*\.\d)/;

/** "$1.08 and $4.54": the figure is the first of a row, and belongs to what's named first. */
const ROW = /^\)?,? and -?\$ ?\(?\d{1,3}\.\d\d\)?/i;
/** "GAAP and adjusted EPS of $1.08 and $1.20": the first isn't the adjusted one. */
const BOTH = /\b(?:gaap|reported|eps|diluted|basic|share),? (?:and|&) (?:adjusted|non-gaap|core|operating)\b/i;
/** "Adjusted EPS increased by $0.70" */
const CHANGE = /\bby (?:approximately |about )?[-$( ]*$/i;
const IN_ORDER = /\brespectively\b/i;
/** "An increase of 12.9% from prior year EPS of $6.20" */
const OF_YEAR_BEFORE = /\b(?:prior|previous|last)[- ](?:fiscal )?year(?:['’]s)? (?:[\w-]+ ){0,2}?(?:eps|net|earnings|income|loss)\b/i;

/** "EPS rose 13% versus Fiscal 2024 adjusted EPS of $3.76" */
const OF_OTHER_SIDE = /\b(?:versus|vs\.?|compared (?:to|with)) [^$;•,]*\b(?:adjusted|non-gaap|core)\b/i;
/** "... and adjusted EPS decreased 4% to $11.19": after a comparison of something else this is the newest again. */
const MOVED_TO = /\b(?:increased|decreased|rose|fell|grew|declined|improved)\b[^$;•]*\bto [-$( ]*$/i;
/** "Adjusted EPS for the outdoor business of $14.58": of a part of the company. */
const OF_PART = /\bper (?:[a-z]+ )*share for the [^,.;$]{1,40}\b(?:business|segment|division)\b/i;

/** How many months a period named in words has. Of a year only what can't be the year of a quarter: "fourth quarter of fiscal 2026". */
const NAMED: [months: number, name: RegExp][] = [
  [3, /\bquarter(?:s|ly)?\b|\bthree[- ]months?\b|\bthree(?= and (?:six|nine|twelve)[- ]months?\b)|\b[1-4]q(?:\d\d|\d{4})?\b|\bq[1-4]\b/gi],
  [6, /\b(?:six|6)[- ]months?\b|\bfirst half\b/gi],
  [9, /\b(?:nine|9)[- ]months?\b/gi],
  [12, /\bfull[- ](?:fiscal[- ])?year\b|\b(?:twelve|12)[- ]months?\b|\b(?:year|5[23] weeks) ended\b|(?<!\bquarter (?:of |in |for )?(?:the )?)\bfiscal(?: year)? (?:20)?\d\d\b(?! (?:first|second|third|fourth|q[1-4])\b)/gi],
];
/** Right behind a figure, its own period: "$4.54 for fiscal 2026". */
const BEHIND = /^\)?(?: \(?\d\)?)?,? (?:for|in) (?:the |our )?(?:[\w-]+ ){0,4}[\w-]+/i;

/** The months of the periods named in `words`, in their order. */
function monthsIn(words: string): number[] {
  const all = NAMED.flatMap(([months, name]) => [...words.matchAll(name)].map((m) => ({ months, at: m.index })));
  return all.sort((a, b) => a.at - b.at).map((one) => one.months);
}

/** The first of a row. "Q4 adjusted EPS of $0.54 and $2.68 for the full year": only the second is of the year. */
function monthsOfFirst(own: number[], named: number[], after: string): number | null {
  const isOfSecond = new Set(own).size === 1 && named.length && !/\band\b/i.test(after);
  return (isOfSecond ? named.at(-1) : own[0] ?? named[0]) ?? null;
}

/**
 * The months of the period a figure belongs to, by the words before and behind it; null where none is named, and
 * "unsure" where several are and the figures stand apart: "for the quarter and the year $1.08, up 3%, and $4.54, respectively".
 */
function monthsOf(before: string, behind: string): number | null | "unsure" {
  const row = ROW.exec(behind)?.[0], after = BEHIND.exec(behind.slice(row?.length ?? 0).slice(0, 80))?.[0] ?? "", own = monthsIn(after), named = monthsIn(before);
  if (row) return monthsOfFirst(own, named, after);
  if (!own.length && new Set(named).size > 1 && IN_ORDER.test(behind.split(/[.;•●◦]\s/)[0]!)) return "unsure";
  return own.at(-1) ?? named.at(-1) ?? null;
}

interface Mention {
  at: number;
  end: number;
  value: number;
  adjusted: boolean;
  /** Basic, or without more than the plain adjusted figure leaves out. */
  other: boolean;
  /** What it's called. */
  words: string;
  /** The first of a row, "$1.08 and $4.54", without words that tell which is which. */
  row: boolean;
  /** The months of the period named in its own sentence; null where that names none. */
  months: number | null;
}

const same = (a: number, b: number) => Math.abs(a - b) < 0.0051;
const isLoss = (words: string, sign: string) => /[-(]/.test(sign) || (/\bloss\b/i.test(words) && !/\b(?:income|earnings)\b|\(loss/i.test(words));

/** An adjusted figure that a sentence gives, and what it calls it. */
export type Said = Pick<Mention, "value" | "words">;

/** Of the year before, of a part of the company, or what the newest is compared with. */
const isOfAnother = (sentence: string, words: string, named: string) =>
  OF_YEAR_BEFORE.test(named) || OF_PART.test(words) || (OF_OTHER_SIDE.test(sentence.slice(-60) + words) && !MOVED_TO.test(words));

/** Every sentence's earnings per share, but for those that are hoped for. */
function mentionsIn(text: string): Mention[] {
  let last = 0;
  return [...text.matchAll(SAID)].flatMap((m): Mention[] => {
    const words = m[0].slice(0, -m[2]!.length), end = m.index + m[0].length, from = last;
    last = end;
    const sentence = text.slice(Math.max(0, m.index - 250), m.index).split(/[.;•●◦]\s/).at(-1)!, behind = text.slice(end, end + 200);
    if (HOPED.test(sentence.slice(-120) + words) || CHANGE.test(words) || MORE.test(behind) || (ROW.test(behind) && BOTH.test(sentence.slice(-45) + words))) return [];
    // What stands before the figure before this one names that one.
    const kind = rowKind(words), named = `${text.slice(Math.max(from, m.index - 45), m.index).split(/[.;•,:]\s|\band\b/).at(-1)!}${words}`;
    const months = monthsOf(sentence + words, behind);
    if (months === "unsure") return [];
    return [{ at: m.index, end, value: Number(m[2]) * (isLoss(words, m[1]!) ? -1 : 1), adjusted: speaksOfAdjusted(named), other: isOfAnother(sentence, words, named) || kind?.diluted === false || kind?.narrower === true, words: named.replace(/ (?:was|were|of|to)\b[^a-z]*$/i, "").trim(), row: months === null && ROW.test(behind), months }];
  });
}

/**
 * The adjusted figure of the period of `months` months whose official one is `known`; null unless all that's said of it
 * agrees. It stands right behind the official one and names no other period, or both name this one, whatever is between.
 */
export function sentenceIn(text: string, known: number | null, months = 3): Said | null {
  if (known === null || !known) return null;
  const all = mentionsIn(text.replace(/\s+/g, " ").replace(/\( /g, "(").replace(/ \)/g, ")"));
  const isOfficial = (m: Mention | undefined): m is Mention => m !== undefined && !m.adjusted && same(m.value, known) && (m.months ?? months) === months;
  const found = all.flatMap((one, i) => {
    if (!one.adjusted || one.other || (one.months ?? months) !== months) return [];
    const next = all[i - 1], named = one.months === null ? undefined : all.slice(0, i).findLast((m) => !m.adjusted && m.months === months);
    return [next, named].some((m) => isOfficial(m) && (m.row || !one.row) && one.at - m.end <= APART) ? [one] : [];
  });
  return found.length && found.every((m) => same(m.value, found[0]!.value)) ? found[0]! : null;
}

export const saidInText = (...asked: Parameters<typeof sentenceIn>): number | null => sentenceIn(...asked)?.value ?? null;
