// What SEC's collected data lacks, from the reports' own files.
import { ofSymbol, type Classes } from "./class-eps.ts";
import { withoutCover } from "./cover-count.ts";
import type { CompanyFacts } from "./facts.ts";
import { HttpError } from "./fetch.ts";
import { ALL_QUARTERS, filesOf, MOST_ABROAD, type OwnFile } from "./filing-facts.ts";
import { missingReports, threeYearsBefore, withoutPerShare, withReports, type Report } from "./financials.ts";

/** What is taken from one file, and kept. */
export type Read = (report: Report, file: OwnFile) => Promise<CompanyFacts & { classes: Classes }>;

/** For the log of a build: how many reports' own files were asked for, how many companies got earnings per share by class from them, how many files couldn't be had or had no accounts, how many companies had as many as are read, how many covers were read, and how many companies have some left for the night after. */
export const ownFiles = { read: 0, byClass: 0, absent: 0, empty: 0, full: 0, covers: 0, unread: 0 };

/** Adds the reports that are filed and that SEC's data has under no number, from their own files. */
export async function withOwnFiles(facts: CompanyFacts, reports: Report[], read: Read): Promise<CompanyFacts> {
  const missing = missingReports(facts, reports), accns = new Set(missing.map((r) => r.accn));
  const found = await filesOf(missing, read);
  if (found.length === MOST_ABROAD) ownFiles.full++;
  for (const more of found) facts = withReports(facts, more, accns);
  return facts;
}

/** Adds the earnings per share of the class that trades as `symbol`, from the own files of reports that give them by class alone. */
export async function withClassEps(facts: CompanyFacts, reports: Report[], symbol: string, read: Read): Promise<CompanyFacts> {
  const wanted = withoutPerShare(facts, reports), accns = new Set(wanted.map((r) => r.accn));
  // By the newest report and not by the day it's read on, or a report would be out of reach on one day that wasn't the day before.
  const now = Date.now(), from = Math.min(now, Math.max(...reports.map((r) => Date.parse(r.end))));
  const latest = (await filesOf(wanted, read, now, { ...ALL_QUARTERS, from })).map((one) => one.classes);
  if (!ofSymbol(latest, symbol).length) return facts;
  ownFiles.byClass++;
  // Too old to be asked for with those: as on the day it was filed.
  const older = threeYearsBefore(wanted), before = older ? await filesOf([older], read, Date.parse(older.filed)) : [];
  for (const more of ofSymbol([...latest, ...before.map((one) => one.classes)], symbol)) facts = withReports(facts, more, accns);
  return facts;
}

/** The sums on the covers of reports by class: those kept from an earlier look, and how to read one more. */
export interface Covers {
  kept: (report: Report) => CompanyFacts | null;
  read: (report: Report, file: OwnFile) => Promise<CompanyFacts>;
}

/** So long are older covers read, all companies together, in one night: about twice what the first one needs. The rest is read the night after. */
const LONGEST = 90 * 60_000, NIGHT = 12 * 60 * 60_000;
export const olderCovers = { since: 0, spent: 0 };

function hasTime(now = Date.now()): boolean {
  if (now - olderCovers.since > NIGHT) Object.assign(olderCovers, { since: now, spent: 0 });
  return olderCovers.spent < LONGEST;
}

/** One cover; null where the report has no file, undefined where it has to be asked for again another day. */
async function coverOf(report: Report, covers: Covers, isNewest: boolean): Promise<CompanyFacts | null | undefined> {
  const kept = covers.kept(report), started = Date.now();
  if (kept || !report.file) return kept;
  if (!isNewest && !hasTime()) return undefined;
  try {
    return await covers.read(report, report.file);
  } catch (error) {
    // Refused: the company's turn comes again, and until then it stays as it was.
    if (error instanceof HttpError && [403, 429].includes(error.status)) throw error;
    return error instanceof HttpError && error.status === 404 ? null : undefined;
  } finally {
    if (!isNewest) olderCovers.spent += Date.now() - started;
  }
}

/**
 * Adds the numbers of shares on the covers of the last two years, from the reports' own files where they're given by class alone.
 * None where the newest that can be read gives no sum: then all go by the averages. `unread`: some have to wait for another night.
 */
export async function withCovers(facts: CompanyFacts, reports: Report[], covers: Covers): Promise<{ facts: CompanyFacts; unread: boolean }> {
  let all = facts, unread = false, first = true;
  for (const [i, report] of withoutCover(facts, reports).entries()) {
    const cover = await coverOf(report, covers, i === 0);
    if (cover === undefined) unread = true;
    if (!cover) continue;
    if (first && !cover.facts) return { facts, unread };
    first = false;
    all = withReports(all, cover, new Set([report.accn]));
  }
  if (unread) ownFiles.unread++;
  return { facts: all, unread };
}
