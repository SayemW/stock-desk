// Company figures from SEC filings.
import { SEC, SEC_CONTACT, USER_AGENT } from "./config.ts";
import { cached } from "./db.ts";
import { HttpError, politeClient, unlessLimited } from "./fetch.ts";
import { ACCOUNTS, shareCounts, withoutShares, type CompanyFacts } from "./facts.ts";
import { annualFigures, financials, hasBusiness, joinFacts, missingReports, threeYearsBefore, trailing, withoutPerShare, withReports, yearlyReturns, type Report } from "./financials.ts";
import { classesIn, ofSymbol } from "./class-eps.ts";
import { ALL_QUARTERS, factsIn, filesOf, MOST_ABROAD, oldestRead, ownFile, type OwnFile } from "./filing-facts.ts";
import { onItsShares } from "./receipt-splits.ts";
import { KNOWN_NUMBERS } from "./sec-numbers.ts";
import { allSymbols } from "./symbols.ts";
import type { Financials, Split } from "../shared/types.ts";

// SEC allows ten requests a second.
const polite = politeClient(150, SEC_CONTACT ? `${USER_AGENT} ${SEC_CONTACT}` : USER_AGENT);
/** Everything asked of SEC goes through here. Node's own errors can hold the contact address, so they stay here. */
export async function askSec(url: string, timeout?: number): Promise<Response> {
  if (!SEC) throw new HttpError(503, "This app asks SEC for nothing");
  return polite(url, timeout).catch((error) => {
    throw error instanceof HttpError ? error : new Error(`${new URL(url).host} couldn't be reached`);
  });
}
const HOUR = 3_600_000;
const json = async <T>(url: string) => (await (await askSec(url)).json()) as T;
const pad = (cik: number) => String(cik).padStart(10, "0");

interface Filings {
  form: string[];
  filingDate: string[];
  reportDate: string[];
  accessionNumber: string[];
  items: string[];
  primaryDocument: string[];
  isInlineXBRL: number[];
}
interface Submissions {
  tickers: string[];
  sic: string;
  sicDescription: string;
  filings: { recent: Filings; /** Lists of what is older, a thousand filings each. */ files?: { name: string; filingTo: string }[] };
}

/** Of a quarter or a year; companies abroad file only yearly ones, by names of their own. */
const REPORTS = new Set(["10-Q", "10-K", "20-F", "40-F"]);

/** Reports of a quarter or a half from abroad: those of a list that have their figures in a file of their own. Most 6-Ks are only news. */
const interimsIn = ({ form, filingDate, reportDate, accessionNumber, primaryDocument, isInlineXBRL }: Filings, cik: number): Report[] => form.flatMap((f, i) =>
  f === "6-K" && isInlineXBRL[i] ? [{ form: f, accn: accessionNumber[i]!, end: reportDate[i] || filingDate[i]!, filed: filingDate[i]!, file: ownFile(cik, accessionNumber[i]!, primaryDocument[i]!) }] : []);

const submissions = (cik: number) =>
  cached(`submissions:6:${cik}`, 6 * HOUR, async () => {
    const all = await json<Submissions>(`https://data.sec.gov/submissions/CIK${pad(cik)}.json`);
    const { form, filingDate, reportDate, accessionNumber, items, primaryDocument, isInlineXBRL } = all.filings.recent;
    const announcements = form.flatMap((f, i) => (f === "8-K" && items[i]!.includes("2.02") ? [filingDate[i]!] : []));
    // SEC's data can trail its index by some days, so the newest reports aren't called missing.
    const settled = new Date(Date.now() - 7 * 24 * HOUR).toISOString().slice(0, 10);
    const reports: Report[] = form.flatMap((f, i) =>
      REPORTS.has(f) && filingDate[i]! < settled
        ? [{ form: f, accn: accessionNumber[i]!, end: reportDate[i]!, filed: filingDate[i]!, ...(isInlineXBRL[i] && { file: ownFile(cik, accessionNumber[i]!, primaryDocument[i]!) }) }]
        : [],
    );
    // An 8-K12B is how a company announces that it has taken another's place.
    const succeeded = filingDate[form.findIndex((f) => f === "8-K12B" || f === "8-K12G3")] ?? null;
    const { tickers, sic, sicDescription } = all, interims = interimsIn(all.filings.recent, cik);
    // Beyond this list only where it's too short: banks file some thousand papers a year for the notes they sell.
    const older = form.includes("6-K") && filingDate.at(-1)! > oldestRead() ? (all.filings.files ?? []).filter((f) => f.filingTo >= oldestRead() && /^CIK[\w-]+\.json$/.test(f.name)).map((f) => f.name) : [];
    return { tickers, sic, industry: sicDescription, announcements: announcements.sort(), reports, interims, older, succeeded };
  });

export function companyKey(name: string): string {
  return name
    .toLowerCase()
    .replace(/\([^)]*\)/g, "") // the exchange's "(REIT)", "(New)", "(D/B/A)"
    .replace(/\/.*$/, "") // SEC's "/MA/" for the state
    .replace(/&/g, "and")
    .replace(/[.']/g, "") // "N.V." is one word,
    .replace(/[^a-z0-9]+/g, " ") // but "Networks,Inc" is two.
    .replace(/\b(the|inc|incorporated|corp|corporation|co|company|ltd|limited|plc|holdings?|group|nv|sa|ag|llc|lp)\b/g, "")
    .replace(/\s+/g, "");
}

/** Where the wording about the kind of share starts in a listed name, or a "New" at its end. */
const SHARE_WORDING = new RegExp(String.raw`(?<=\S.*)\b(?:${[
  "class [a-z]", "series [a-z0-9]+", "common", "ordinary share", "sponsored", "sponosred", "american deposit[ao]ry", "(?:global )?depositary",
  "subordinate", "(?:limited )?voting", "ads", "adrs?", "(?:ny|new york) registry", "shares of beneficial", "beneficial unit",
  "(?:limited|operating) partnership unit", "reit", "new$",
].join("|")})s?\b.*$`, "i");

type Names = Record<string, number[]>;

/** At least this much of a name, as a key, has to be the same. */
const SURE = 6;
/** More than this many look alike by chance. */
const ALIKE = 5;

/**
 * The numbers of the companies a listed name may mean, likeliest first: those with that name, with it
 * before the wording about the share, or with one that is longer or shorter at the end.
 */
export function namedLike(listed: string, names: Names): number[] {
  const name = listed.replace(/^d\/?b\/?a\s+/i, "");
  const key = companyKey(name.replace(SHARE_WORDING, ""));
  const same = [...(names[companyKey(name)] ?? []), ...(names[key] ?? [])];
  const alike = key.length < SURE ? [] : Object.keys(names).filter((k) => k !== key && k.length >= SURE && (k.startsWith(key) || key.startsWith(k)));
  alike.sort((a, b) => Math.abs(a.length - key.length) - Math.abs(b.length - key.length));
  return [...new Set([...same.slice(0, ALIKE), ...(alike.length <= ALIKE ? alike.flatMap((k) => names[k]!).slice(0, ALIKE) : [])])];
}

/** One figure of all companies for one quarter's end; empty where there's no such list. */
async function frame(tag: string, unit: string, quarter: string) {
  const url = `https://data.sec.gov/api/xbrl/frames/${tag}/${unit}/${quarter}I.json`;
  const answer = await json<{ data: { cik: number; entityName: string; accn: string }[] }>(url).catch((error) => {
    if (error instanceof HttpError && error.status === 404) return { data: [] };
    throw error;
  });
  return answer.data;
}

/** Two figures that between them nearly every company files. */
const ANY_COMPANY = [["us-gaap/Assets", "USD"], ["dei/EntityCommonStockSharesOutstanding", "shares"]] as const;

const quarterOf = (day: Date) => `CY${day.getUTCFullYear()}Q${Math.floor(day.getUTCMonth() / 3) + 1}`;

/** Adds the filers in the quarter `back` quarters before `day`. */
async function addFilers(names: Names, day: Date, back: number): Promise<void> {
  const q = new Date(Date.UTC(day.getUTCFullYear(), Math.floor(day.getUTCMonth() / 3) * 3 - 3 * back));
  // There are no such lists of what's filed under the international names, but foreign companies give their share count.
  for (const [tag, unit] of ANY_COMPANY) {
    for (const { cik, entityName } of await frame(tag, unit, quarterOf(q))) {
      const list = (names[companyKey(entityName)] ??= []);
      if (!list.includes(cik)) list.push(cik);
    }
  }
}

/** Company numbers by name, from recent quarters. */
const filersByName = () =>
  cached("sec:filers:3", 7 * 24 * HOUR, async () => {
    const names: Names = {};
    for (let back = 1; back <= 4; back++) await addFilers(names, new Date(), back);
    return names;
  });

/** Results announced this many days ago or less show that a company was listed until lately. */
const LATELY = 200;
/** A company that no longer has any ticker at SEC but has announced results in the time before `day`, as one does whose shares have become those of a new parent. */
const isUnlisted = ({ tickers, announcements }: Awaited<ReturnType<typeof submissions>>, day: string) =>
  !tickers.length && (announcements.filter((a) => a <= day).at(-1) ?? "") > new Date(Date.parse(day) - LATELY * 24 * HOUR).toISOString().slice(0, 10);

/** Stocks that go by such a company, with its number: while no company has the ticker, and when the figures of a new parent without earnings or sales are read. For a build's log. */
export const underFormer = new Map<string, number>();

/** SEC's own ticker list, or null where it can't be had: it wants a contact address, and the other ways do without it. */
export const tickerList = () =>
  cached("sec:tickers", 24 * HOUR, () =>
    json<Record<string, { cik_str: number; ticker: string }>>("https://www.sec.gov/files/company_tickers.json")
      .then((all) => Object.fromEntries(Object.values(all).map((c) => [c.ticker, c.cik_str])), unlessLimited(() => null)));

/** The company's SEC number, or null if it can't be told for certain. */
async function findCik(symbol: string): Promise<number | null> {
  const ticker = symbol.replace(".", "-");
  const listed = SEC_CONTACT ? await tickerList() : null;
  // The list and a name only suggest a company; its filings record must have the ticker too.
  const isIt = async (cik: number) => (await submissions(cik)).tickers.includes(ticker);
  for (const cik of [listed?.[ticker], KNOWN_NUMBERS.get(symbol)]) if (cik && (await isIt(cik))) return cik;
  const name = (await allSymbols()).find((s) => s.symbol === symbol)?.name;
  if (!name) return null;
  const names = await filersByName();
  for (const cik of namedLike(name, names)) if (await isIt(cik)) return cik;
  return unlistedLike(names[companyKey(name)] ?? []);
}

/** A new parent can go for some time without the ticker at SEC, after the company under it has lost it: which of these it is, or null if it can't be told. */
async function unlistedLike(numbers: number[]): Promise<number | null> {
  const today = new Date().toISOString().slice(0, 10), found = [];
  for (const cik of numbers.slice(0, ALIKE)) {
    const one = await submissions(cik);
    if (isUnlisted(one, today)) found.push({ cik, isParent: one.succeeded !== null });
  }
  // Once the parent has announced results of its own, it is the one.
  const parents = found.filter((f) => f.isParent), [one, ...others] = parents.length ? parents : found;
  return one && !others.length ? one.cik : null;
}

const NOT_FOUND: Financials = {
  quarters: [],
  years: [],
  note: "Couldn't match this stock to a company at SEC. Starting with SEC_CONTACT set to your email address may help (see docs/settings.md).",
};

export async function fetchFacts(cik: number): Promise<CompanyFacts> {
  try {
    return await json<CompanyFacts>(`https://data.sec.gov/api/xbrl/companyfacts/CIK${pad(cik)}.json`);
  } catch (error) {
    if (error instanceof HttpError && error.status === 404) return {};
    throw error;
  }
}

/** Kept for the stocks looked at. The pass over all stocks doesn't keep them: they're megabytes each. */
const companyFacts = (cik: number) => cached(`facts:${cik}`, 12 * HOUR, () => fetchFacts(cik));

/** So many older lists at most. */
const MOST_LISTS = 4;

/** A company's reports of a quarter or a half from abroad. SEC's collected data has lacked most of them since the spring of 2026, so they are never called missing. */
async function interimsOf(cik: number): Promise<Report[]> {
  const { interims, older } = await submissions(cik), found = [...interims];
  for (const name of older.slice(0, MOST_LISTS)) {
    found.push(...await cached(`interims:1:${name}`, 7 * 24 * HOUR, async () => interimsIn(await json<Filings>(`https://data.sec.gov/submissions/${name}`), cik)));
  }
  return found;
}

/**
 * A new holding company gets a new number and leaves its history under the old one. Finds the old
 * one by name, among companies that no longer list a ticker, and checks that the figures agree. Until
 * the new one has filed any earnings or sales there's nothing to check by: then the old one has to have been listed until lately.
 */
async function formerOf(cik: number, symbol: string, facts: CompanyFacts) {
  const current = await submissions(cik), name = current.succeeded && (await allSymbols()).find((s) => s.symbol === symbol)?.name;
  if (!name) return null;
  const key = companyKey(name);
  const candidates = await cached(`predecessors:${cik}`, 7 * 24 * HOUR, async () => {
    // Long after the change the old company is only in the quarters from before it.
    const then: Names = {};
    await addFilers(then, new Date(current.succeeded!), 1);
    return [...new Set([...((await filersByName())[key] ?? []), ...(then[key] ?? [])])].filter((c) => c !== cik);
  });
  const day = current.succeeded!, isNew = !hasBusiness(facts);
  const matches = [];
  for (const old of candidates) {
    const former = await submissions(old);
    if (former.tickers.length > 0 || (isNew && !isUnlisted(former, day))) continue;
    const joined = joinFacts(await companyFacts(old), facts, day);
    if (joined) matches.push({ cik: old, joined, former, day });
  }
  // Two that fit can't be told apart, so neither is taken.
  const [match] = matches;
  if (!match || matches.length > 1) return null;
  if (isNew) underFormer.set(symbol, match.cik);
  return match;
}

async function withPredecessor(cik: number, symbol: string, facts: CompanyFacts) {
  const { announcements, reports } = await submissions(cik), interims = await interimsOf(cik), match = await formerOf(cik, symbol, facts);
  if (!match) return { facts, announcements, reports, interims };
  return {
    facts: match.joined,
    announcements: [...new Set([...match.former.announcements.filter((a) => a < match.day), ...announcements])].sort(),
    reports: [...match.former.reports.filter((r) => r.end <= match.day), ...reports],
    interims,
  };
}

/** The number a company had before a new parent took its place, and the day of that, if it was after `since`. */
export async function formerNumber(cik: number, symbol: string, since: string): Promise<{ cik: number; day: string } | null> {
  if (((await submissions(cik)).succeeded ?? "") <= since) return null;
  const former = await formerOf(cik, symbol, await fetchFacts(cik));
  return former && { cik: former.cik, day: former.day };
}

/** The number SEC's data has each report under, for the periods that ended in one quarter. */
const reportHolders = (quarter: string) =>
  cached(`sec:holders:${quarter}`, 24 * HOUR, async () => {
    const holders: Record<string, number> = {};
    // A year's balance sheet is listed under the last report that repeats it, and not every company gives the second.
    for (const [tag, unit] of ANY_COMPANY) {
      for (const { accn, cik } of await frame(tag, unit, quarter)) holders[accn] = cik;
    }
    return holders;
  });

/** Enough for the quarters kept and the year before them. */
const JOINT_REACH = 1000 * 24 * HOUR;

/**
 * Adds the reports SEC's data keeps under another company's number, as it does with many that a
 * parent files together with its subsidiaries. The report's own number tells that it's the same one,
 * and what the data holds from it is the parent's: figures of one subsidiary alone are left out there.
 */
async function withJointReports(facts: CompanyFacts, reports: Report[], factsOf: typeof fetchFacts): Promise<CompanyFacts> {
  // Companies abroad file for themselves.
  const missing = missingReports(facts, reports).filter((r) => r.form.startsWith("10-") && Date.now() - Date.parse(r.end) < JOINT_REACH);
  const accns = new Set(missing.map((r) => r.accn));
  const numbers = new Set<number>();
  // A quarter can end some days into the next calendar quarter.
  for (const quarter of new Set(missing.map((r) => quarterOf(new Date(Date.parse(r.end) - 15 * 24 * HOUR))))) {
    const holders = await reportHolders(quarter);
    for (const accn of accns) if (holders[accn]) numbers.add(holders[accn]);
  }
  for (const number of numbers) facts = withReports(facts, await factsOf(number), accns);
  return facts;
}

/** For the log of a build: how many reports' own files were asked for, how many companies got earnings per share by class from them, how many files couldn't be had or had no accounts, and how many companies had as many as are read. */
export const ownFiles = { read: 0, byClass: 0, absent: 0, empty: 0, full: 0 };

/** The file goes by the name of the document with the figures, which in a 40-F is an attachment. Then the filing's list has it. */
export async function textOfOwnFile(url: string): Promise<string> {
  const text = async (from: string) => (await askSec(from, 120_000)).text();
  try {
    return await text(url).catch(async (error) => {
      if (!(error instanceof HttpError) || error.status !== 404) throw error;
      const folder = url.slice(0, url.lastIndexOf("/")), { directory } = await json<{ directory: { item: { name: string }[] } }>(`${folder}/index.json`);
      const other = directory.item.find(({ name }) => /^[\w.-]+_htm\.xml$/.test(name));
      if (!other) throw error;
      return text(`${folder}/${other.name}`);
    });
  } catch (error) {
    ownFiles.absent++;
    throw error;
  }
}

/** A file has some megabytes, what is taken from it far less; and it never changes. */
const readOwnFile = (report: Report, { cik, url }: OwnFile) =>
  cached(`report:2:${report.accn}`, 90 * 24 * HOUR, async () => {
    ownFiles.read++;
    const text = await textOfOwnFile(url), found = factsIn(text, cik, report);
    if (!ACCOUNTS.some((names) => found.facts?.[names])) ownFiles.empty++;
    return { ...found, classes: classesIn(text, cik, report) };
  });

/** Adds the reports that are filed and that SEC's data has under no number, from their own files. */
async function withOwnFiles(facts: CompanyFacts, reports: Report[]): Promise<CompanyFacts> {
  const missing = missingReports(facts, reports), accns = new Set(missing.map((r) => r.accn));
  const found = await filesOf(missing, readOwnFile);
  if (found.length === MOST_ABROAD) ownFiles.full++;
  for (const more of found) facts = withReports(facts, more, accns);
  return facts;
}

/** Adds the earnings per share of the class that trades as `symbol`, from the own files of reports that give them by class alone. */
async function withClassEps(facts: CompanyFacts, reports: Report[], symbol: string): Promise<CompanyFacts> {
  const wanted = withoutPerShare(facts, reports), accns = new Set(wanted.map((r) => r.accn));
  const latest = (await filesOf(wanted, readOwnFile, Date.now(), ALL_QUARTERS)).map((one) => one.classes);
  if (!ofSymbol(latest, symbol).length) return facts;
  ownFiles.byClass++;
  // Too old to be asked for with those: as on the day it was filed.
  const older = threeYearsBefore(wanted), before = older ? await filesOf([older], readOwnFile, Date.parse(older.filed)) : [];
  for (const more of ofSymbol([...latest, ...before.map((one) => one.classes)], symbol)) facts = withReports(facts, more, accns);
  return facts;
}

/** The company's number, remembered for a week; a miss for an hour. One without a ticker is looked for again the next day, as a new parent may have it by then; where nothing else is found it stays for its week. */
async function cikOf(symbol: string): Promise<number | null> {
  const key = `cik:2:${symbol}`, find = () => findCik(symbol), cik = (await cached(key, 7 * 24 * HOUR, find)) ?? (await cached(key, HOUR, find));
  if (!cik || (await submissions(cik)).tickers.length) return cik;
  const now = await cached(`${key}:again`, 20 * HOUR, find);
  return now && now !== cik ? cached(key, 0, () => Promise.resolve(now)) : cik;
}

/** `factsOf` is `fetchFacts` where many companies are read and their facts aren't to be kept. */
export async function companyFinancials(symbol: string, splits: Split[], factsOf = companyFacts): Promise<Financials> {
  const cik = await cikOf(symbol);
  if (cik === null) return NOT_FOUND;
  const { facts, announcements, reports, interims } = await withPredecessor(cik, symbol, await factsOf(cik));
  // The company's own figures still show if the other lists can't be had.
  const all = await withJointReports(facts, reports, factsOf).then((joint) => withOwnFiles(joint, [...reports, ...interims]).catch(() => joint)).catch(() => facts);
  const told = await withClassEps(all, reports, symbol).catch(() => all);
  const on = await onItsShares(symbol, told, splits);
  return financials(on.facts, on.splits, announcements, reports);
}

/** What a company has filed lately; `latest` changes when there's a new report. */
export async function filingState(symbol: string) {
  const cik = await cikOf(symbol);
  if (cik === null) return null;
  const { tickers, sic, industry, reports, interims, announcements } = await submissions(cik), [report] = reports, [interim] = interims;
  if (!tickers.length) underFormer.set(symbol, cik);
  // Both, as they can be of one day.
  const newest = [report, interim].flatMap((r) => (r ? [r.accn] : [])).join("+");
  return { cik, sic, industry, latest: `${newest} ${announcements.at(-1) ?? ""}` };
}

/** How many quarters and years every rating and screen reads. Those before them are kept apart. */
const QUARTERS = 9, YEARS = 6;

/** Everything kept about a company, worked out the same way as the panel's figures. `since`: splits before that day aren't known. */
export async function companyRecord(symbol: string, cik: number, splits: Split[], since?: string) {
  const { facts: own, announcements, reports, interims } = await withPredecessor(cik, symbol, await fetchFacts(cik));
  const joint = await withOwnFiles(await withJointReports(own, reports, fetchFacts), [...reports, ...interims]);
  const all = await withClassEps(joint, reports, symbol), facts = since ? withoutShares(all, since) : all;
  const on = await onItsShares(symbol, facts, splits), { quarters, years, currency, missing } = financials(on.facts, on.splits, announcements, reports);
  const counts = shareCounts(facts, splits);
  return {
    ...(currency && { currency }), ...(on.isPerShare && { isPerShare: on.isPerShare }),
    quarters: quarters.slice(-QUARTERS),
    trailing: { eps: trailing(quarters, "eps"), sales: trailing(quarters, "sales") },
    trailing5: { eps: trailing(quarters, "eps", [5]), sales: trailing(quarters, "sales", [5]) },
    years: years.slice(-YEARS),
    annuals: yearlyReturns(facts, years.slice(-5).map((y) => y.end)),
    annual: annualFigures(facts, years.findLast((y) => y.eps !== null || y.sales !== null)?.end),
    shares: counts.at(-1)?.shares ?? null,
    counts,
    older: { quarters: quarters.slice(0, -QUARTERS), years: years.slice(0, -YEARS), missing },
  };
}
