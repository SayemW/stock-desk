// What the headings over a column of a results release say: which period it is of, and on which basis.
import { daysAfter } from "./periods.ts";

export interface Heading {
  /** Null where the words say neither, or both. */
  length: "quarter" | "other" | null;
  /** How many months it is of; 0 for a year to date, null where the words don't say. */
  months: number | null;
  /** "09-30", if a day is named. */
  day: string | null;
  year: number | null;
  /** The number of the fiscal quarter, where it's named instead of the day. */
  number: number | null;
}

const MONTHS = ["jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec"];
const NAMED_DAY = /\b(jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*\.?\s*(\d{1,2})(?!\d)/gi;
const DAY_FIRST = /\b(\d{1,2})\s+(jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*\b/gi;
/** "30-Sep-26" */
const DASHED = /\b(\d{1,2})-(jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*-(?:20)?(\d\d)\b/gi;
const NUMBERS = /\b(\d{1,2})\/(\d{1,2})\/(20)?(\d\d)\b/g;

const QUARTER = /\b(?:three|3)[- ]months?\b|\b(?:1[2-7]|twelve|thirteen|fourteen|sixteen|seventeen)[- ]weeks?\b|\bquarter(?:s|ly)?\b|\bqtrs?\b|\bq[1-4]\b|\bq[1-4](?=['’ ]?(?:fy)?\d\d)|\b[1-4]q/i;
const LONGER = /\b(?:two|three)[- ](?:fiscal )?quarters\b|\b(?:six|nine|twelve|6|9|12)[- ]months?\b|\b(?:2[4-8]|3[6-9]|40|5[23]|twenty|thirty|forty|fifty)[- ](?:\w+[- ])?weeks?\b|\b(?:fiscal |full[- ]?|calendar )?years?[- ]ended\b|\bfull[- ]?(?:fiscal )?year\b|\byear[- ]to[- ]date\b|\bytd\b|\b(?:fy|fiscal years?)\b(?!\s*['’]?\d)|\btrailing\b|\bttm\b|\bannual\b|\b(?:6|9|12)mo?s?\b(?= ?['’]?(?:20)?\d\d\b)/i;
const LONGER_BY: readonly [months: number, words: RegExp][] = [
  [6, /\b6mo?s?\b(?= ?['’]?(?:20)?\d\d\b)|\btwo[- ](?:fiscal )?quarters\b|\b(?:six|6)[- ]months?\b|\b(?:2[4-8]|twenty[- ](?:four|five|six|seven|eight))[- ]weeks?\b/i],
  [9, /\b9mo?s?\b(?= ?['’]?(?:20)?\d\d\b)|\bthree[- ](?:fiscal )?quarters\b|\b(?:nine|9)[- ]months?\b|\b(?:3[6-9]|40|thirty[- ](?:six|seven|eight|nine)|forty)[- ]weeks?\b/i],
  [12, /\b(?:twelve|12)[- ]months?\b|\b(?:5[23]|fifty[- ](?:two|three))[- ]weeks?\b|\byears?[- ]ended\b|\bfull[- ]?(?:fiscal )?year\b|\b(?:fy|fiscal years?)\b(?!\s*['’]?\d)|\bannual\b/i],
];
/** The fiscal year up to the end of the quarter, however many months that is. */
const SO_FAR = 0;
/** Whether a heading that names `months` can be over the figures of the months asked for. */
export const isOf = (months: number | null, asked: number) => months === asked || (months === SO_FAR && asked !== 3);
/** Twelve months that end with any quarter, not with the fiscal year. */
const ROLLING = /\btrailing\b|\bttm\b/i;

function monthsOf(text: string): number | null {
  const found = LONGER_BY.filter(([, words]) => words.test(text));
  if (ROLLING.test(text) || found.length > 1) return null;
  // "Fiscal year to date" isn't the whole year.
  const named = found[0]?.[0] ?? null;
  return (named ?? 12) === 12 && /\byear[- ]to[- ]date\b|\bytd\b/i.test(text) ? SO_FAR : named;
}

/** Not what was earned: a change, or what's hoped for. */
const NOT_ACTUAL = /%|Δ|\by\/y\b|\bq\/q\b|\byoy\b|\bqoq\b|\bchange\b|\bvariance\b|\bvs\b|\bincrease\b|\bgrowth\b|\bguidance\b|\boutlook\b|\bforecast|\bestimate|\bexpected\b|\bprojected\b|\bpro forma\b|\blow\b|\bhigh\b|\brange\b|\bmidpoint\b|\bcurrency[- ]neutral\b|\bconstant[- ]currenc/i;

const ORDINALS = ["first", "second", "third", "fourth"];
const pad = (n: number) => String(n).padStart(2, "0");
const only = <T>(found: Iterable<T>): T | null => {
  const [first, ...more] = new Set(found);
  return first !== undefined && !more.length ? first : null;
};

export function fiscalNumber(text: string): number | null {
  const found = [...text.matchAll(/\bq([1-4])(?!\d)|\b([1-4])(?:q|(?:st|nd|rd|th)(?: fiscal)?[- ](?:quarter|qtr)\b)|\b(first|second|third|fourth)(?: fiscal)?[- ]quarter/gi)];
  return only(found.map(([, after, before, word]) => (word ? ORDINALS.indexOf(word.toLowerCase()) + 1 : Number(after ?? before))));
}

/** A footnote's number right behind the year, as in "October 31, 20261". */
const NOTED = /(\b[a-z]{3,9}\.? \d{1,2}, 20[1-4]\d)\d(?!\d)/gi;

function years(text: string): number[] {
  const full = [...text.replace(NOTED, "$1").matchAll(/(?<![\d,.$])(20[1-4]\d)(?![\d,]|\.\d)/g)].map(([, y]) => Number(y));
  if (full.length) return full;
  // "Q3'26", "3Q26", "FY26"
  return [...text.matchAll(/(?:\bq[1-4]|\b[1-4]q|\bfy)\s*(?:fy)?\s*['’]?\s?(\d\d)\b/gi)].map(([, y]) => 2000 + Number(y));
}

function days(text: string): { days: string[]; years: number[] } {
  const found: string[] = [], also: number[] = [];
  for (const [, month, day] of text.matchAll(NAMED_DAY)) found.push(`${pad(MONTHS.indexOf(month!.toLowerCase()) + 1)}-${pad(Number(day))}`);
  if (!found.length) for (const [, day, month] of text.matchAll(DAY_FIRST)) found.push(`${pad(MONTHS.indexOf(month!.toLowerCase()) + 1)}-${pad(Number(day))}`);
  for (const [, month, day, , year] of text.matchAll(NUMBERS)) {
    found.push(`${pad(Number(month))}-${pad(Number(day))}`);
    also.push(2000 + Number(year));
  }
  for (const [, day, month, year] of text.matchAll(DASHED)) {
    found.push(`${pad(MONTHS.indexOf(month!.toLowerCase()) + 1)}-${pad(Number(day))}`);
    also.push(2000 + Number(year));
  }
  return { days: found, years: also };
}

/** "Q3'23 YTD" or "First Three Quarters" is the year up to that quarter, not the quarter. */
const UP_TO = /\b(?:two|three)[- ](?:fiscal )?quarters\b|(?:\bq[1-4]|\b[1-4]q)[ '’\d]{0,8}(?:ytd|year[- ]to[- ]date)\b/i;

/** Null for a column that doesn't hold what was earned in a period. */
export function readHeading(text: string): Heading | null {
  if (NOT_ACTUAL.test(text)) return null;
  const quarter = QUARTER.test(text) && !UP_TO.test(text), longer = LONGER.test(text), found = days(text);
  return {
    length: quarter === longer ? null : quarter ? "quarter" : "other",
    months: quarter === longer ? null : quarter ? 3 : monthsOf(text),
    day: only(found.days), year: only([...years(text), ...found.years]), number: fiscalNumber(text),
  };
}

/** A fiscal year is named for the year it ends in, or, ending this many days into one at most, for the one before. */
const NAMED_BEFORE = 155, QUARTER_DAYS = 91;

/**
 * Whether a column without a day can be of the quarter that ends on `end`, the fiscal year's `number`th, or of the year
 * so far. An older one may have the same official earnings by chance, or since the company has restated its own.
 */
export function mayEndOn(heading: Pick<Heading, "year" | "number">, { end, number, months = 3 }: { end: string; number?: number | null; months?: number }): boolean {
  if (number == null || heading.year === null) return true;
  const yearEnd = daysAfter(end, (4 - number) * QUARTER_DAYS);
  return heading.year >= Number(daysAfter(yearEnd, -NAMED_BEFORE).slice(0, 4)) && (months !== 3 || (heading.number ?? number) === number);
}

/** `heading` with what it lacks taken from the text beside or before the table. */
export function completed(heading: Heading, ...others: string[]): Heading {
  let { length, months, day, year, number } = heading;
  for (const text of others) {
    const other = readHeading(text.replace(/[%]/g, "").replace(new RegExp(NOT_ACTUAL.source, "gi"), ""));
    if (!other) continue;
    if (length === null) ({ length, months } = other);
    // A day beside the table is only about the quarter's end if nothing in the column says which quarter.
    if (number === null) day ??= other.day;
    year ??= other.year;
    if (day === null) number ??= other.number;
  }
  return { length, months, day, year, number };
}

export type Basis = "adjusted" | "official" | "neither";
/** "Core" alone can be a company's name. */
const ADJUSTED = /\bnon[- ]?gaap\b|\badjusted\b|\bcore (?:\w+ ){0,3}(?:earnings|eps|income|loss|profit|results)\b|\bnormali[sz]ed\b|\bas adjusted\b|\bcash eps\b/i;

/** Whether a heading says that what's below it is earnings per share; "in millions, except per share data" is of the whole table. */
export const isPerShare = (text: string) => PER_SHARE.test(text) && !/\bexcept\b|\b(?:thousand|million|billion)s?\b/i.test(text) && readHeading(text) !== null;

/** The basis a column's heading names; null if it names none. */
export function columnBasis(heading: string): Basis | null {
  // Over the items and what they come to alike.
  const text = heading.replace(/\beps impact\b/gi, "EPS");
  const official = /\bas reported\b|(?<!non[- ]?)\bgaap\b|\bifrs\b|\breported\b/i.test(text), adjusted = ADJUSTED.test(text);
  if (/\b(?:adjustments?|reconciling|items|impact|effect)\b/i.test(text)) return "neither";
  return official === adjusted ? null : adjusted ? "adjusted" : "official";
}

const PER_SHARE = /\bper\b[^.;]*\bshares?\b|\beps\b|\bper ads\b|\bper unit\b/i;
const PROFIT = /\bearnings?\b|\bincome\b|\bloss(?:es)?\b|\beps\b|\bprofit\b/i;
/** Per share too, but of something else, of a part of what was earned, or only one of the items between the two figures. */
const OTHER = /\bfee[- ]related\b|\bdividends?\b|\bdistribut|\bbook value\b|\bfunds from\b|\bn?a?ffo\b|\bebitda\b|\bcash flow|\brevenues?\b|\bsales\b|\btangible\b|\bnet asset|\brepurchase|\bweighted[- ]average\b|\bdiscontinued\b|\bundistributed\b|\bpre-?tax\b|\bper ads\b|\bper unit\b|\bbefore (?:(?:non-?gaap|income|the) )*tax|\bnet investment income\b|\bguidance\b|\boutlook\b|\btarget|\bexpected\b|\bestimated\b|\bptpp\b|\bpre-?provision\b|\bshares used\b|\bused to\b|\bfor (?:(?:basic|diluted) )?(?:earnings|loss|eps)\b.*\bcalculation\b|holders\W{0,3} equity\b/i;
/** Beside the plain adjusted figure: as if the company had always been as it is now, or of a part of it. */
const AS_IF = /\bcomparable\b|\bstandalone\b|\borganic\b|\bcore adjusted\b/i;
/** At other exchange rates than those of the time. */
const OTHER_MONEY = /\bcurrency[- ]neutral\b|\bconstant[- ](?:currenc|fx\b)/i;
const ITEM = /\badjustments?\b|\bimpact\b|\beffects?\b|\bamorti[sz]ation\b|\brestructuring\b|\bcharges?\b|\bcosts?\b|\bexpenses?\b|\bcompensation\b|\bimpairments?\b|\bacquisition|\blitigation\b|\btax(?:es)?\b|\bgains?\b|\bunreali[sz]ed\b|\bcumulative\b|\ballocat|\bdilutive\b|\bspecial\b|\bchange\b|\bgrowth\b/i;
/** A figure without some items, whether it's called adjusted or not. */
const WITHOUT = /\bexcluding\b|, less\b|\bexcludes\b|\bexclusive of\b|\bbefore\b|\bex-|\bexcl\b|\bprior to\b/i;
const OPERATING = /\boperating (?:earnings|eps|income|loss|\(loss\)|profit|net income)\b/i;

export interface RowKind {
  basis: "adjusted" | "official";
  /** Null where the words say neither, or both, as of a loss. */
  diluted: boolean | null;
  /** It names what it leaves out, so another adjusted figure beside it goes before it. */
  narrower: boolean;
  /** By a name that managers of funds have for it: one that's called adjusted goes before it. */
  ofFunds: boolean;
  /** Of what goes on; the figure of everything goes before it. */
  continuing: boolean;
}

/** "Net income and earnings per share for Adjusted net income calculation" is the official figure that the adjusting begins with. */
const TO_ADJUST = /\bfor (?:the )?(?:adjusted|non-?gaap)\b.*\bcalculation\b.*/i;

/** What all earnings per share are, named by a few. */
const AFTER_TAX = /\b(?:post|after)-tax\b/gi;

/**
 * What managers of funds call their adjusted earnings. Before taxes, or only from fees, it's a part of them, and per
 * unit it's what a partnership can pay out.
 */
const OF_FUNDS = /\b(?:after-tax )?distributable earnings\b|\bafter-tax realized income\b|\b(?:after-tax )?(?:ANI|DE)(?=,? (?:attributable |per ))/g;
const OF_FUNDS_ANY = new RegExp(OF_FUNDS.source.replaceAll("ANI|DE", "(?!)"), "gi");
const byName = (label: string) => label.replace(OF_FUNDS, "adjusted earnings").replace(OF_FUNDS_ANY, "adjusted earnings");

/** Whether earnings are called by one of these names. */
export const isOfFunds = (label: string) => byName(label) !== label;

/** The end of a long label, which begins with such a name if there's one in it. */
export function shortened(label: string): string {
  const end = label.slice(-60), at = [OF_FUNDS, OF_FUNDS_ANY].map((name) => label.search(name)).filter((i) => i >= 0);
  return at.length && !isOfFunds(end) ? label.slice(Math.min(...at)) : end;
}

/** A footnote's mark right behind the last letter: "EPS1". */
const MARK = /\b(eps)\d\b/gi;

/** What a row holds by its label; null if not earnings per share. */
export function rowKind(words: string): RowKind | null {
  const label = byName(words).replace(MARK, "$1").replace(TO_ADJUST, "").replace(AFTER_TAX, "");
  if (!PER_SHARE.test(label) || !PROFIT.test(label) || OTHER.test(label) || OTHER_MONEY.test(label)) return null;
  const without = WITHOUT.test(label), adjusted = ADJUSTED.test(label) || OPERATING.test(label) || without;
  // "Restructuring charges per share" is an item; "Adjusted earnings per share excluding restructuring charges" isn't.
  const item = (without ? label.slice(0, label.search(WITHOUT)) : label).replace(/\bnon-?gaap adjustments? to\b/i, "adjustment").replace(/\bafter non-?gaap tax adjustments?\b/i, "");
  if (ITEM.test(item)) return null;
  const diluted = /\bdilut|\bassuming dilution\b/i.test(label), basic = /\bbasic\b/i.test(label);
  return {
    basis: adjusted ? "adjusted" : "official", diluted: diluted === basic ? null : diluted,
    narrower: without || (adjusted && AS_IF.test(label)), ofFunds: isOfFunds(words), continuing: /\bcontinuing\b/i.test(label),
  };
}

/** "In millions, except per share data" says nothing of a column. */
const UNITS = /\bexcept\b|\bin (?:thousands|millions|billions)\b/i;
/** Rows of what was earned as a whole, whose figure under "Per share" is earnings per share. */
const NET = /^(?:(?:as )?(?:adjusted|non-?gaap|core|reported|gaap) )?net (?:income|earnings|loss|\(loss\))/i;

/**
 * What a figure holds where "per share" is over its column and the row only names the basis, as
 * "Adjusted" or "Reported earnings", or net income. Every other row there is an item between the two.
 */
export function kindByColumn(label: string, over: readonly string[]): RowKind | null {
  if (label.length > 80 || OTHER_MONEY.test(label)) return null;
  const words = over.filter((text) => !UNITS.test(text)).join(" ");
  if (NET.test(label) && PER_SHARE.test(words)) return rowKind(`${label} ${words}`);
  const column = over.map(rowKind).find((k) => k !== null);
  if (!column || ITEM.test(label)) return null;
  if (/^(?:as )?(?:adjusted|(?:comparable \()?non-?gaap)\b/i.test(label)) return { ...column, basis: "adjusted" };
  return /^(?:as )?(?:reported|gaap)\b/i.test(label) ? { ...column, basis: "official" } : null;
}

/** Whether the text of a release speaks of adjusted earnings per share, in a table or not. */
export const speaksOfAdjusted = (text: string) =>
  /\b(?:adjusted|non-?\s?gaap|core|normali[sz]ed)\b(?:(?!ebitda|fee[- ]related|cash flow|funds from|book value|\bffo\b)[^.;:]){0,70}(?:\beps\b|\b(?:earnings|income|loss|profit)\b[^.;:]{0,60}\bper\b[^.;:]{0,25}\bshare)/i.test(text);

/** Whether it gives a figure per share under one of the names that managers of funds have for it. */
export const speaksOfFunds = (text: string) => /\badjusted earnings\b[^.;:]{0,60}\bper\b[^.;:]{0,25}\bshare/i.test(byName(text));

/** Whether it gives the earnings that funds pay out, which aren't taken for adjusted ones. */
export const speaksOfDistributable = (text: string) => /\bdistributable earnings\b(?:[^.;:]|\.\d){0,60}\bper\b[^.;:]{0,25}\b(?:share|unit)/i.test(text);
