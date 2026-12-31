// The results releases a company attaches to its filings at SEC (8-K, item 2.02), and the adjusted
// earnings per share in them. SEC's data has only the official ones. The text of a release isn't kept.
import { askSec, companyFinancials, filingState, formerNumber } from "./sec.ts";
import { history } from "./yahoo.ts";
import { readTables } from "../shared/html-tables.ts";
import { daysBetween } from "../shared/periods.ts";
import { isSentence, releaseEps, type Expected, type Pair, type ReleaseEps } from "../shared/release-eps.ts";
import type { Period, Split } from "../shared/types.ts";

export interface ReleaseRow {
  symbol: string;
  /** The quarter's last day; null where there's no release to read. */
  quarter: string | null;
  /** All on today's shares. */
  adjusted: Pair;
  official: Pair;
  /** The filing's address. */
  filing: string | null;
  /** The label of the row the adjusted figure is from, or why there is none. */
  how: string;
}
export interface Filing {
  accn: string;
  filed: string;
  /** Not filed as results, so that it may hold no release at all. */
  perhaps?: boolean;
  /** The company that filed it, where that isn't the one asked for. */
  cik?: number;
}

const NONE: Pair = { now: null, before: null };
/** Filings older than this are of quarters that three newer ones have followed. */
const RECENT = 330;
/** A company that has reported a quarter reports the next within this many days of the last one's end. */
const NEXT = 100, QUARTER = 91;
const DAY = 86_400_000;

/** A release filed elsewhere comes out within this many days of the report. */
const BESIDE = 4;

interface Recent { form: string[]; items: string[]; accessionNumber: string[]; filingDate: string[]; reportDate: string[] }
interface Listed extends Filing { form: string; items: string; end: string }

const listed = (page: Recent): Listed[] => page.form.map((form, i) => ({
  form, items: page.items[i]!, accn: page.accessionNumber[i]!, filed: page.filingDate[i]!, end: page.reportDate[i]!,
}));

/**
 * For a quarterly or yearly report without results announced before it: the report itself, which some
 * companies attach the release to, and what they filed for another reason about the same day.
 */
export function perhapsResults(all: readonly Listed[], results: readonly Filing[]): Filing[] {
  const reports = all.filter((f) => /^10-[QK]$/.test(f.form) && !results.some((r) => r.filed > f.end && daysBetween(f.filed, r.filed) <= BESIDE));
  return reports.flatMap((report) => [
    ...all.filter((f) => f.form === "8-K" && f.items.includes("9.01") && Math.abs(daysBetween(report.filed, f.filed)) <= BESIDE), report,
  ]).map(({ accn, filed }) => ({ accn, filed, perhaps: true }));
}

/** The filings that announce results, or may do so, newest first. SEC keeps the older ones of a company that files a lot on pages of their own. */
export async function announcements(cik: number, now: number, reach = RECENT): Promise<Filing[]> {
  const from = new Date(now - reach * DAY).toISOString().slice(0, 10);
  const answer = await askSec(`https://data.sec.gov/submissions/CIK${String(cik).padStart(10, "0")}.json`);
  const { recent, files = [] } = ((await answer.json()) as { filings: { recent: Recent; files?: { name: string; filingTo: string }[] } }).filings;
  const pages = [recent];
  for (const { name, filingTo } of files) {
    if (filingTo > from && /^CIK[\w-]+\.json$/.test(name)) pages.push((await (await askSec(`https://data.sec.gov/submissions/${name}`)).json()) as Recent);
  }
  const all = pages.flatMap(listed).filter((f) => f.filed > from);
  const results = all.filter((f) => f.form === "8-K" && f.items.includes("2.02")).map(({ accn, filed }) => ({ accn, filed }));
  return [...results, ...perhapsResults(all, results)].sort((a, b) => b.filed.localeCompare(a.filed));
}

/** The same with those of the company whose place it took, from before that day. */
export async function allAnnouncements(cik: number, symbol: string, now: number, reach = RECENT): Promise<Filing[]> {
  const own = await announcements(cik, now, reach), former = await formerNumber(cik, symbol, new Date(now - reach * DAY).toISOString().slice(0, 10));
  if (!former) return own;
  const before = (await announcements(former.cik, now, reach)).filter((f) => f.filed < former.day).map((f) => ({ ...f, cik: former.cik }));
  return [...own, ...before].sort((a, b) => b.filed.localeCompare(a.filed));
}

/** The end of the quarter that results announced on `filed` are of. SEC's data may not have it yet. */
export function quarterOf(filed: string, ends: readonly string[]): string | null {
  const last = ends.filter((end) => daysBetween(end, filed) >= 5).sort().at(-1);
  if (!last) return null;
  const since = daysBetween(last, filed);
  return since <= NEXT ? last : new Date(Date.parse(last) + Math.floor((since - 5) / QUARTER) * QUARTER * DAY).toISOString().slice(0, 10);
}

/** The addresses of the exhibits of type 99 in a filing's index, in their order. */
export function exhibits(index: string, folder: string): string[] {
  return readTables(index).flatMap(({ rows }) => rows.flatMap((row) => {
    const file = row.map((c) => /^[\w.-]+\.html?\b/i.exec(c.text)?.[0]).find(Boolean);
    return file && row.some((c) => /^EX-99/i.test(c.text)) ? [`${folder}/${file}`] : [];
  }));
}

/** How many of today's shares one share of `day` has become. */
export const sinceSplit = (splits: readonly Split[], day: string) => splits.filter((s) => s.date > day).reduce((product, s) => product * s.ratio, 1);
export const times = ({ now, before }: Pair, factor: number): Pair => {
  const by = (x: number | null) => (x === null ? null : Number((x * factor).toFixed(4)));
  return { now: by(now), before: by(before) };
};

const YEAR = 364.5, NEAR = 11, OLD = 700;

/** Which quarter of the fiscal year ends on `end`, by the end of an earlier year; null if that's in doubt. */
export function fiscalNumber(end: string, years: readonly { end: string }[]): number | null {
  const last = years.at(-1)?.end;
  if (!last) return null;
  const since = daysBetween(last, end), into = ((since % YEAR) + YEAR) % YEAR, number = Math.round(into / QUARTER);
  return Math.abs(into - number * QUARTER) <= NEAR ? number || 4 : null;
}

/** The official figures of a whole year, or of the quarters of it so far added up, and those of the year before. */
function officialPair({ quarters, years }: Pick<Known, "quarters" | "years">, end: string, months: number): Pair {
  const of = (list: readonly Period[], back: number) => list.find((p) => Math.abs(daysBetween(p.end, end) - back) <= NEAR && !p.epsEstimated)?.eps ?? null;
  const total = (back: number) => {
    if (months === 12) return of(years, back);
    const each = Array.from({ length: months / 3 }, (_, i) => of(quarters, back + i * QUARTER));
    return each.includes(null) ? null : each.reduce<number>((sum, x) => sum + x!, 0);
  };
  return { now: total(0), before: total(YEAR) };
}

/** What is known of a quarter from SEC's data, on the shares of when one of today's was `factor`. An estimate is nothing to check by. */
function expectedOf({ quarters, years }: Known, end: string, factor: number, months: number): Expected {
  // The figures of years ago may have been restated since, so a release of that time can differ from them.
  const old = daysBetween(end, quarters.at(-1)?.end ?? end) > OLD;
  if (months !== 3) return { end, months, official: times(officialPair({ quarters, years }, end, months), factor), derived: old || months !== 12, number: fiscalNumber(end, years) };
  const at = (back: number) => quarters.find((q) => Math.abs(daysBetween(q.end, end) - back) <= NEAR && !q.epsEstimated);
  const now = at(0), before = at(YEAR);
  return { end, official: times({ now: now?.eps ?? null, before: before?.eps ?? null }, factor), derived: old || (now?.epsDerived ?? false), number: fiscalNumber(end, years) };
}

const folderOf = (cik: number, { accn, cik: by = cik }: Filing) => `https://www.sec.gov/Archives/edgar/data/${by}/${accn.replaceAll("-", "")}`;
const indexOf = (cik: number, filing: Filing) => `${folderOf(cik, filing)}/${filing.accn}-index.htm`;
/** The more a release says, the higher. */
const worth = (r: ReleaseEps) => (r.adjusted.now !== null ? (isSentence(r.how) ? 2.5 : 3) : r.how.startsWith("not sure") ? 2 : r.official.now !== null ? 1 : 0);

/** The exhibit of a filing that says most; null if it has none. */
async function readFiling({ cik, text }: Known, filing: Filing, expected: Expected): Promise<ReleaseEps | null> {
  const folder = folderOf(cik, filing);
  let best: ReleaseEps | null = null;
  for (const url of exhibits(await text(indexOf(cik, filing)), folder).slice(0, 3)) {
    const found = releaseEps(await text(url), expected);
    if (!best || worth(found) > worth(best)) best = found;
    if (worth(best) === 3) break;
  }
  return best;
}

/** What one quarter's filings say, by the one that says most. More than one is a first estimate, a correction, or about something else. */
export async function readQuarter(known: Known, end: string, filings: readonly Filing[], months = 3): Promise<ReleaseRow> {
  const { symbol, cik, splits } = known;
  let best: ReleaseRow | null = null, most = -1;
  for (const filing of filings.slice(0, 3)) {
    const factor = sinceSplit(splits, filing.filed);
    const found = await readFiling(known, filing, expectedOf(known, end, factor, months));
    const much = found ? worth(found) : -1;
    if (best && much <= most) continue;
    most = much;
    best = {
      symbol, quarter: found?.end ?? end, adjusted: times(found?.adjusted ?? NONE, 1 / factor), official: times(found?.official ?? NONE, 1 / factor),
      filing: indexOf(cik, filing), how: found?.how ?? "no exhibit with a release",
    };
    if (most === 3) break;
  }
  return best!;
}

export interface Known {
  symbol: string;
  cik: number;
  quarters: readonly Period[];
  years: readonly Period[];
  splits: readonly Split[];
  /** Fetches one page of a filing. */
  text(url: string): Promise<string>;
}

export const fetchText = async (url: string) => (await askSec(url)).text();

/** The company's latest `count` quarters with a release, newest first; one row that says why if there is none. */
export async function resultsReleases(symbol: string, count = 3, now = Date.now()): Promise<ReleaseRow[]> {
  const none = (how: string): ReleaseRow[] => [{ symbol, quarter: null, adjusted: NONE, official: NONE, filing: null, how }];
  const state = await filingState(symbol);
  if (!state) return none("not found at SEC");
  const { splits } = await history(symbol), { quarters, years } = await companyFinancials(symbol, splits);
  const filings = await announcements(state.cik, now), ends = quarters.map((q) => q.end);
  if (!filings.length) return none("no results release in its filings");
  if (!ends.length) return none("no quarters in SEC data to go by");
  const byQuarter = [...Map.groupBy(filings, (f) => quarterOf(f.filed, ends))].flatMap(([end, of]) => (end ? [{ end, of }] : []));
  const rows: ReleaseRow[] = [];
  for (const { end, of } of byQuarter.sort((a, b) => b.end.localeCompare(a.end))) {
    if (rows.length === count) break;
    const row = await readQuarter({ symbol, cik: state.cik, quarters, years, splits, text: fetchText }, end, of);
    if (row.adjusted.now !== null || !of.every((f) => f.perhaps)) rows.push(row);
  }
  return rows.length ? rows : none("no results release in its filings");
}
