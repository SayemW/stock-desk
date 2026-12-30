// What SEC's collected data lacks, from the reports' own files.
import { ofSymbol, type Classes } from "./class-eps.ts";
import { withoutCover } from "./cover-count.ts";
import type { CompanyFacts } from "./facts.ts";
import { ALL_QUARTERS, filesOf, MOST_ABROAD, type OwnFile } from "./filing-facts.ts";
import { missingReports, threeYearsBefore, withoutPerShare, withReports, type Report } from "./financials.ts";

/** What is taken from one file, and kept. */
export type Read = (report: Report, file: OwnFile) => Promise<CompanyFacts & { classes: Classes; cover: CompanyFacts }>;

/** For the log of a build: how many reports' own files were asked for, how many companies got earnings per share by class from them, how many files couldn't be had or had no accounts, and how many companies had as many as are read. */
export const ownFiles = { read: 0, byClass: 0, absent: 0, empty: 0, full: 0 };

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
  const latest = (await filesOf(wanted, read, Date.now(), ALL_QUARTERS)).map((one) => one.classes);
  if (!ofSymbol(latest, symbol).length) return facts;
  ownFiles.byClass++;
  // Too old to be asked for with those: as on the day it was filed.
  const older = threeYearsBefore(wanted), before = older ? await filesOf([older], read, Date.parse(older.filed)) : [];
  for (const more of ofSymbol([...latest, ...before.map((one) => one.classes)], symbol)) facts = withReports(facts, more, accns);
  return facts;
}

/** Adds the number of shares on the newest report's cover, from its own file where it's given by class alone. While that file can't be had, it's the one on the cover before. */
export async function withCover(facts: CompanyFacts, reports: Report[], read: Read): Promise<CompanyFacts> {
  for (const report of withoutCover(facts, reports)) {
    const [file] = await filesOf([report], read);
    if (file) return withReports(facts, file.cover, new Set([report.accn]));
  }
  return facts;
}
