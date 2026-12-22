// The results releases a company attaches to its filings at SEC (8-K, item 2.02), and the adjusted
// earnings per share in them. SEC's data has only the official ones. The text of a release isn't kept.
import { askSec, companyFinancials, filingState } from "./sec.ts";
import { history } from "./yahoo.ts";
import { readTables } from "../shared/html-tables.ts";
import { daysBetween } from "../shared/periods.ts";
import { releaseEps, type Expected, type Pair, type ReleaseEps } from "../shared/release-eps.ts";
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
}

const NONE: Pair = { now: null, before: null };
/** Filings older than this are of quarters that three newer ones have followed. */
const RECENT = 330;
/** A company that has reported a quarter reports the next within this many days of the last one's end. */
const NEXT = 100, QUARTER = 91;
const DAY = 86_400_000;

/** The filings that announce results, newest first. */
async function announcements(cik: number, now: number): Promise<Filing[]> {
  interface Recent { form: string[]; items: string[]; accessionNumber: string[]; filingDate: string[] }
  const answer = await askSec(`https://data.sec.gov/submissions/CIK${String(cik).padStart(10, "0")}.json`);
  const { recent } = ((await answer.json()) as { filings: { recent: Recent } }).filings;
  return recent.form.flatMap((form, i) => {
    const filed = recent.filingDate[i]!;
    return form === "8-K" && recent.items[i]!.includes("2.02") && now - Date.parse(filed) < RECENT * DAY ? [{ accn: recent.accessionNumber[i]!, filed }] : [];
  }).sort((a, b) => b.filed.localeCompare(a.filed));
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
const sinceSplit = (splits: readonly Split[], day: string) => splits.filter((s) => s.date > day).reduce((product, s) => product * s.ratio, 1);
const times = ({ now, before }: Pair, factor: number): Pair => {
  const by = (x: number | null) => (x === null ? null : Number((x * factor).toFixed(4)));
  return { now: by(now), before: by(before) };
};

const YEAR = 364.5, NEAR = 11;

/** Which quarter of the fiscal year ends on `end`, by the end of an earlier year; null if that's in doubt. */
export function fiscalNumber(end: string, years: readonly { end: string }[]): number | null {
  const last = years.at(-1)?.end;
  if (!last) return null;
  const since = daysBetween(last, end), into = ((since % YEAR) + YEAR) % YEAR, number = Math.round(into / QUARTER);
  return Math.abs(into - number * QUARTER) <= NEAR ? number || 4 : null;
}

/** What is known of a quarter from SEC's data, on the shares of when one of today's was `factor`. An estimate is nothing to check by. */
function expectedOf({ quarters, years }: Known, end: string, factor: number): Expected {
  const at = (back: number) => quarters.find((q) => Math.abs(daysBetween(q.end, end) - back) <= NEAR && !q.epsEstimated);
  const now = at(0), before = at(YEAR);
  return { end, official: times({ now: now?.eps ?? null, before: before?.eps ?? null }, factor), derived: now?.epsDerived ?? false, number: fiscalNumber(end, years) };
}

const folderOf = (cik: number, accn: string) => `https://www.sec.gov/Archives/edgar/data/${cik}/${accn.replaceAll("-", "")}`;
const text = async (url: string) => (await askSec(url)).text();
/** The more a release says, the higher. */
const worth = (r: ReleaseEps) => (r.adjusted.now !== null ? 3 : r.how.startsWith("not sure") ? 2 : r.official.now !== null ? 1 : 0);

/** The exhibit of a filing that says most; null if it has none. */
async function readFiling(cik: number, { accn }: Filing, expected: Expected): Promise<ReleaseEps | null> {
  const folder = folderOf(cik, accn);
  let best: ReleaseEps | null = null;
  for (const url of exhibits(await text(`${folder}/${accn}-index.htm`), folder).slice(0, 3)) {
    const found = releaseEps(await text(url), expected);
    if (!best || worth(found) > worth(best)) best = found;
    if (worth(best) === 3) break;
  }
  return best;
}

/** What one quarter's filings say, by the one that says most. More than one is a first estimate, a correction, or about something else. */
async function readQuarter(known: Known, end: string, filings: readonly Filing[]): Promise<ReleaseRow> {
  const { symbol, cik, splits } = known;
  let best: ReleaseRow | null = null, most = -1;
  for (const filing of filings.slice(0, 3)) {
    const factor = sinceSplit(splits, filing.filed);
    const found = await readFiling(cik, filing, expectedOf(known, end, factor));
    const much = found ? worth(found) : -1;
    if (best && much <= most) continue;
    most = much;
    best = {
      symbol, quarter: found?.end ?? end, adjusted: times(found?.adjusted ?? NONE, 1 / factor), official: times(found?.official ?? NONE, 1 / factor),
      filing: `${folderOf(cik, filing.accn)}/${filing.accn}-index.htm`, how: found?.how ?? "no exhibit with a release",
    };
    if (most === 3) break;
  }
  return best!;
}

interface Known {
  symbol: string;
  cik: number;
  quarters: readonly Period[];
  years: readonly Period[];
  splits: readonly Split[];
}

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
  for (const { end, of } of byQuarter.sort((a, b) => b.end.localeCompare(a.end)).slice(0, count)) {
    rows.push(await readQuarter({ symbol, cik: state.cik, quarters, years, splits }, end, of));
  }
  return rows;
}
