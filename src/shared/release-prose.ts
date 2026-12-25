// Where no table has them, a release may still say it in a sentence: "EPS was $1.06, and adjusted EPS was $1.56".
// The official figure that's known, right before the adjusted one, tells that it's of the quarter asked for.
import { rowKind, speaksOfAdjusted } from "./release-periods.ts";

/** Names of earnings per share, with whatever a company puts behind them: marks of footnotes, "(non-GAAP)", whose they are. */
const EPS = "(?:eps|(?:net )?(?:earnings|income|loss|\\(loss\\)|results?)[^.;:$•]{0,60}?\\bper (?:(?:common|ordinary|diluted|basic) )*share)";
const SAID = new RegExp(`\\b${EPS}(?:[^.;:$•]|\\.(?!\\s)){0,90}?(-?\\$ ?\\(?|\\(\\$ ?)(\\d{1,3}\\.\\d\\d)(?!\\d)`, "gi");
/** How far apart the two may stand. */
const APART = 260;
const HOPED = /\b(?:expect\w*|guidance|outlook|forecast\w*|anticipat\w*|range\w*|target\w*|midpoint)\b/i;
/** Right behind the figure the other end of a range, or the next figure of a row: then it's no sentence. */
const MORE = /^\)?\s*(?:[-–—]|to\b|\/)?\s*(?:-?\$|\(?\$?\d)/;

interface Mention {
  at: number;
  end: number;
  value: number;
  adjusted: boolean;
  /** Basic, or without more than the plain adjusted figure leaves out. */
  other: boolean;
}

const same = (a: number, b: number) => Math.abs(a - b) < 0.0051;
const isLoss = (words: string, sign: string) => /[-(]/.test(sign) || (/\bloss\b/i.test(words) && !/\b(?:income|earnings)\b|\(loss/i.test(words));

/** Every sentence's earnings per share, but for those that are hoped for. */
function mentionsIn(text: string): Mention[] {
  return [...text.matchAll(SAID)].flatMap((m): Mention[] => {
    const words = m[0].slice(0, -m[2]!.length), before = text.slice(Math.max(0, m.index - 45), m.index), end = m.index + m[0].length;
    if (HOPED.test(text.slice(Math.max(0, m.index - 120), m.index).split(/[.;•]\s/).at(-1)! + words) || MORE.test(text.slice(end))) return [];
    const kind = rowKind(words), named = `${before.split(/[.;•,:]\s|\band\b/).at(-1)!}${words}`;
    return [{ at: m.index, end, value: Number(m[2]) * (isLoss(words, m[1]!) ? -1 : 1), adjusted: speaksOfAdjusted(named), other: kind?.diluted === false || kind?.narrower === true }];
  });
}

/** The adjusted figure of the quarter whose official one is `known`; null unless all that's said of it agrees. */
export function saidInText(text: string, known: number | null): number | null {
  if (known === null || !known) return null;
  const all = mentionsIn(text.replace(/\s+/g, " ").replace(/\( /g, "(").replace(/ \)/g, ")"));
  const found = all.flatMap((one, i) => {
    const last = all[i - 1];
    return one.adjusted && !one.other && last && !last.adjusted && same(last.value, known) && one.at - last.end <= APART ? [one.value] : [];
  });
  return found.length && found.every((v) => same(v, found[0]!)) ? found[0]! : null;
}
