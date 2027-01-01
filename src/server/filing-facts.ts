// The figures in one report's own file, for a report that SEC's collected data doesn't have (yet). Every
// report since about 2019 has this file beside its document, with the same names and the same sums.
import type { CompanyFacts, Fact } from "./facts.ts";
import type { Report } from "./financials.ts";
import { HttpError } from "./fetch.ts";

/** A report's own file, and the number of the company whose figures are to be taken from it. */
export interface OwnFile { cik: number; url: string }

/** Where the file is, by the name of the document it was made from. */
export const ownFile = (cik: number, accn: string, document: string): OwnFile =>
  ({ cik, url: `https://www.sec.gov/Archives/edgar/data/${cik}/${accn.replaceAll("-", "")}/${document.replace(/\.html?$/, "_htm.xml")}` });

export const inside = (text: string, name: string) => new RegExp(`<(?:\\w+:)?${name}\\b[^>]*>\\s*([^<]*?)\\s*</`).exec(text)?.[1];
export const blocks = (xml: string, name: string) => [...xml.matchAll(new RegExp(`<((?:\\w+:)?${name})\\s[^>]*?\\bid="([^"]+)"[^>]*>(.*?)</\\1>`, "gs"))].map(([, , id, text]) => [id!, text!] as const);

type When = Pick<Fact, "start" | "end">;

const isWhole = (context: string) => !/<(?:\w+:)?(?:segment|scenario)\b/.test(context);

/** The periods and days by their name in the file, none of another company: unless asked otherwise for the company as a whole, not for a segment or a share class. */
export function periodsOf(xml: string, cik: number, isWanted = isWhole): Map<string, When> {
  return new Map(blocks(xml, "context").flatMap(([id, text]) => {
    if (Number(inside(text, "identifier")) !== cik || !isWanted(text)) return [];
    const start = inside(text, "startDate"), end = inside(text, "endDate") ?? inside(text, "instant");
    return end ? [[id, { ...(start && { start }), end }] as const] : [];
  }));
}

/** As the collected data has them: "USD", "shares", "USD/shares". */
export const unitsOf = (xml: string) => new Map(blocks(xml, "unit").map(([id, text]) =>
  [id, [...text.matchAll(/<(?:\w+:)?measure>\s*(?:[\w-]+:)?([\w-]+)\s*</g)].map(([, name]) => name).join("/")]));

/** The figures of one file, in the form of the collected data. */
export function factsIn(xml: string, cik: number, { accn, form, filed }: Pick<Report, "accn" | "form" | "filed">): CompanyFacts {
  const periods = periodsOf(xml, cik), units = unitsOf(xml), facts: NonNullable<CompanyFacts["facts"]> = {};
  for (const [, names, tag, attributes, text] of xml.matchAll(/<(us-gaap|ifrs-full|dei):(\w+)\s([^>]*[^>/])>\s*(-?[\d.]+)\s*</g)) {
    const when = periods.get(/\bcontextRef="([^"]+)"/.exec(attributes!)?.[1] ?? ""), unit = units.get(/\bunitRef="([^"]+)"/.exec(attributes!)?.[1] ?? "");
    if (!when || !unit) continue;
    (((facts[names!] ??= {})[tag!] ??= { units: {} }).units[unit] ??= []).push({ ...when, val: Number(text), accn, form, filed });
  }
  return { facts };
}

/** Older ones aren't worth it: a year's comparison and the ratings read nothing before. */
const DAY = 86_400_000, REACH = 400 * DAY;
/** A company abroad may take four months for its yearly report, and until then the last one is its newest. */
const REACH_ABROAD = 500 * DAY;
/** The day from which on filings can be about a period that is read. */
export const oldestRead = (now = Date.now()) => new Date(now - REACH_ABROAD).toISOString().slice(0, 10);
/** Some megabytes each. */
const MOST = 4;
/** From abroad also those of the quarters, which the collected data mostly lacks: five and the year's. */
export const MOST_ABROAD = 6;
/**
 * Where a figure is in the reports' own files alone, all nine quarters need six: the oldest but one is a year less nine months, and
 * those stand in the report of a year after them. Where others give it for the company as a whole, a quarter can be in its own report
 * alone, so the reach is that of nine quarters. It's counted from the newest report.
 */
export const ALL_QUARTERS = { most: 6, reach: 740 * DAY };
/** How many files, and how far back from which time on. */
type Reach = typeof ALL_QUARTERS & { from?: number };
/** A file can come a little after its report. */
const LATE = 7 * DAY;

const isInterim = (r: Report) => r.form === "6-K";
/** Whether a report can be left out for now. One of a quarter from abroad is never called missing, so nothing would have it asked for again. */
function canWait(error: unknown, report: Report, now: number): boolean {
  if (error instanceof HttpError && error.status !== 404) return false;
  return !isInterim(report) || (error instanceof HttpError && now - Date.parse(report.filed) > LATE);
}

/** What `read` finds in the files of those missing reports that are recent: a year's before those of a quarter from abroad, which may be many. One that can't be had is left out, unless SEC refuses to answer at all or it wouldn't be asked for again. */
export async function filesOf<T>(missing: readonly Report[], read: (report: Report, file: OwnFile) => Promise<T>, now = Date.now(), all?: Reach): Promise<T[]> {
  const isHome = (r: Report) => r.form.startsWith("10-"), most = all?.most ?? (missing.every(isHome) ? MOST : MOST_ABROAD);
  const wanted = missing.filter((r) => (all?.from ?? now) - Date.parse(r.end) < (all?.reach ?? (isHome(r) ? REACH : REACH_ABROAD))).sort((a, b) => Number(isInterim(a)) - Number(isInterim(b)) || b.end.localeCompare(a.end)).slice(0, most), found: T[] = [];
  for (const report of wanted) {
    if (!report.file) continue;
    try {
      found.push(await read(report, report.file));
    } catch (error) {
      if (!canWait(error, report, now)) throw error;
    }
  }
  return found;
}
