// Where no table has them, a release may still say it in a sentence: "EPS was $1.06, and adjusted EPS was $1.56".
// The official figure that's known, right before the adjusted one, tells that it's of the quarter asked for.
import { rowKind, speaksOfAdjusted } from "./release-periods.ts";

/** Names of earnings per share, with whatever a company puts behind them: marks of footnotes, "(non-GAAP)", whose they are. */
const EPS = "(?:eps|(?:net )?(?:earnings|income|loss|\\(loss\\)|results?)[^.;:$•]{0,60}?\\bper (?:(?:common|ordinary|diluted|basic) )*share)";
const SAID = new RegExp(`\\b${EPS}(?:[^.;:$•]|\\.(?!\\s)){0,90}?(-?\\$ ?\\(?|\\(\\$ ?)(\\d{1,3}\\.\\d\\d)(?!\\d)`, "gi");
/** How far apart the two may stand. */
const APART = 260;
const HOPED = /\b(?:expect\w*|guidance|outlook|forecast\w*|anticipat\w*|range\w*|target\w*|midpoint)\b/i;
/** Right behind the figure the other end of a range, or the next figure of a row: then it's no sentence. A footnote's mark is a digit alone. */
const MORE = /^\)?\s*(?:(?:[-–—]|to\b|\/)\s*[-($]*\d|-?\(?\$|[-(]?\d[\d,]*\.\d)/;

/** "$1.08 and $4.54, respectively": which is which stands elsewhere. */
const IN_ORDER = /\brespectively\b/i;
/** "An increase of 12.9% from prior year EPS of $6.20" */
const OF_YEAR_BEFORE = /\b(?:prior|previous|last)[- ](?:fiscal )?year(?:['’]s)? (?:[\w-]+ ){0,2}?(?:eps|net|earnings|income|loss)\b/i;

/** How many months a period named in words has. Of a year only what can't be the year of a quarter: "fourth quarter of fiscal 2026". */
const NAMED: [months: number, name: RegExp][] = [
  [3, /\bquarter(?:ly)?\b|\bthree[- ]months?\b|\b[1-4]q(?:\d\d|\d{4})?\b|\bq[1-4]\b/gi],
  [6, /\b(?:six|6)[- ]months?\b|\bfirst half\b/gi],
  [9, /\b(?:nine|9)[- ]months?\b/gi],
  [12, /\bfull[- ](?:fiscal[- ])?year\b|\b(?:twelve|12)[- ]months?\b|\b(?:year|5[23] weeks) ended\b|(?<!\bquarter (?:of |in |for )?(?:the )?)\bfiscal(?: year)? (?:20)?\d\d\b(?! (?:first|second|third|fourth|q[1-4])\b)/gi],
];
/** Right behind a figure, its own period: "$4.54 for fiscal 2026". */
const BEHIND = /^\)?(?: \(?\d\)?)?,? (?:for|in) (?:the |our )?(?:[\w-]+ ){0,4}[\w-]+/i;

/** The months of the period that stands last in `words`; null where none is named. */
function monthsIn(words: string): number | null {
  const all = NAMED.flatMap(([months, name]) => [...words.matchAll(name)].map((m) => ({ months, at: m.index })));
  return all.sort((a, b) => a.at - b.at).at(-1)?.months ?? null;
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
  /** The months of the period named in its own sentence; null where that names none. */
  months: number | null;
}

const same = (a: number, b: number) => Math.abs(a - b) < 0.0051;
const isLoss = (words: string, sign: string) => /[-(]/.test(sign) || (/\bloss\b/i.test(words) && !/\b(?:income|earnings)\b|\(loss/i.test(words));

/** An adjusted figure that a sentence gives, and what it calls it. */
export type Said = Pick<Mention, "value" | "words">;

/** Every sentence's earnings per share, but for those that are hoped for. */
function mentionsIn(text: string): Mention[] {
  let last = 0;
  return [...text.matchAll(SAID)].flatMap((m): Mention[] => {
    const words = m[0].slice(0, -m[2]!.length), end = m.index + m[0].length, from = last;
    last = end;
    const sentence = text.slice(Math.max(0, m.index - 250), m.index).split(/[.;•●]\s/).at(-1)!;
    if (HOPED.test(sentence.slice(-120) + words) || MORE.test(text.slice(end)) || IN_ORDER.test(text.slice(end, end + 200).split(/[.;•●]\s/)[0]!)) return [];
    // What stands before the figure before this one names that one.
    const kind = rowKind(words), named = `${text.slice(Math.max(from, m.index - 45), m.index).split(/[.;•,:]\s|\band\b/).at(-1)!}${words}`;
    const months = monthsIn(BEHIND.exec(text.slice(end, end + 80))?.[0] ?? "") ?? monthsIn(sentence + words);
    return [{ at: m.index, end, value: Number(m[2]) * (isLoss(words, m[1]!) ? -1 : 1), adjusted: speaksOfAdjusted(named), other: OF_YEAR_BEFORE.test(named) || kind?.diluted === false || kind?.narrower === true, words: named.replace(/ (?:was|were|of|to)\b[^a-z]*$/i, "").trim(), months }];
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
    return [next, named].some((m) => isOfficial(m) && one.at - m.end <= APART) ? [one] : [];
  });
  return found.length && found.every((m) => same(m.value, found[0]!.value)) ? found[0]! : null;
}

export const saidInText = (...asked: Parameters<typeof sentenceIn>): number | null => sentenceIn(...asked)?.value ?? null;
