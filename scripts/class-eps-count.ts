// For counting, before it goes in, what earnings per share by class of shares would change: SEC's answers for the companies
// that lack some, kept on the machine of the run, and read there by the code of a branch. The app and the builds don't use it.
//   SEC_CONTACT=<address> DATA_DIR=<empty folder> node scripts/class-eps-count.ts get COMPANIES.sqlite DIR
//   DATA_DIR=<another empty folder> node scripts/class-eps-count.ts read COMPANIES.sqlite DIR OUT.jsonl CODE
// With COMPANIES="V KKR" those, whether they lack any or not: one with estimates everywhere lacks none, and gets other figures all the same. The second has no address. CODE is a checkout's folder; each code is read with in a process and a DATA_DIR of its own, as
// what one keeps of a report would be taken for the other's.
// The log is public: it gives counts and symbols, and never an error's own text.
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { gunzipSync, gzipSync } from "node:zlib";
import { ACCOUNTS, type CompanyFacts } from "../src/server/facts.ts";
import { HttpError } from "../src/server/fetch.ts";
import { ownFile } from "../src/server/filing-facts.ts";
import { companyRecord, filingState, textOfOwnFile } from "../src/server/sec.ts";
import type { Company, Period, Split } from "../src/shared/types.ts";

/** What a rating reads: the latest four quarters and two years. */
const QUARTERS = 4, YEARS = 2;
/** So many reports of a company, the newest first, and none older than that before the newest of all: as many as nine quarters need. */
const DAY = 86_400_000, MOST = 6, REACH = 740 * DAY;
const THREE_YEARS = 3 * 365.25 * DAY, NEAR = 40 * DAY;
/** The build of the evening needs SEC for itself. */
const LONGEST = 40 * 60_000;
const PER_SHARE = /^(?:EarningsPerShare(?:Diluted|BasicAndDiluted|Basic)|NetIncomeLossNetOfTaxPerOutstandingLimitedPartnershipUnitDiluted|(?:Diluted|BasicAndDiluted|Basic)EarningsLossPerShare)$/;

export interface Wanted { symbol: string; splits: Split[] }

const lacks = (list: readonly Period[], last: number) => list.slice(-last).some((p) => p.eps === null);

/** The stored companies that are named, or else those without the earnings per share of one of the latest periods, and the splits known of them. */
export function wantedIn(db: DatabaseSync, named: ReadonlySet<string> = new Set()): Wanted[] {
  const rows = db.prepare("SELECT symbol, filed, data FROM companies WHERE outcome = 'ok' AND data IS NOT NULL ORDER BY symbol").all();
  return rows.flatMap(({ symbol, filed, data }) => {
    const { quarters, years } = JSON.parse(String(data)) as Company;
    return (named.size ? named.has(String(symbol)) : lacks(quarters, QUARTERS) || lacks(years, YEARS)) ? [{ symbol: String(symbol), splits: JSON.parse(/\[.*\]$/.exec(String(filed))?.[0] ?? "[]") as Split[] }] : [];
  });
}

interface Filings { form: string[]; accessionNumber: string[]; reportDate: string[]; primaryDocument: string[]; isInlineXBRL: number[] }

/** The own files of a company's newest reports and of its yearly one of three years before the newest, but for those that give earnings per share for the company as a whole. */
export function filesWanted(cik: number, { form, accessionNumber, reportDate, primaryDocument, isInlineXBRL }: Filings, facts: CompanyFacts, now = Date.now()): string[] {
  const labels = ACCOUNTS.flatMap((names) => Object.entries(facts.facts?.[names] ?? {})).filter(([label]) => PER_SHARE.test(label));
  const gives = new Set(labels.flatMap(([, { units }]) => Object.values(units).flatMap((list) => list.map((f) => f.accn))));
  const all = form.flatMap((name, i) => (/^(?:10-[QK]|20-F|40-F)$/.test(name) && isInlineXBRL[i] && !gives.has(accessionNumber[i]!) ? [i] : [])).sort((a, b) => reportDate[b]!.localeCompare(reportDate[a]!));
  const yearly = all.filter((i) => form[i] !== "10-Q"), older = yearly.filter((i) => Math.abs(Date.parse(reportDate[yearly[0]!]!) - Date.parse(reportDate[i]!) - THREE_YEARS) <= NEAR).slice(0, 1);
  const newest = Math.min(now, Math.max(...form.flatMap((name, i) => (/^(?:10-[QK]|20-F|40-F)$/.test(name) ? [Date.parse(reportDate[i]!)] : []))));
  return [...all.filter((i) => newest - Date.parse(reportDate[i]!) < REACH).slice(0, MOST), ...older].map((i) => ownFile(cik, accessionNumber[i]!, primaryDocument[i]!).url);
}

const placeOf = (dir: string, url: string) => join(dir, `${createHash("sha256").update(url).digest("hex")}.gz`);

/** From here on each good answer is kept in `dir` by its address, and that there is none. What was asked with isn't. */
export function keepAnswers(dir: string, from = globalThis.fetch): typeof fetch {
  return async (url, init) => {
    const answer = await from(url, init);
    if (answer.status === 404) writeFileSync(placeOf(dir, String(url)), "");
    if (!answer.ok) return answer;
    const body = Buffer.from(await answer.arrayBuffer());
    writeFileSync(placeOf(dir, String(url)), gzipSync(body, { level: 1 }));
    return new Response(body);
  };
}

/** Nothing is asked of anybody: what was kept is the answer. `unknown` is told what was never asked, and so isn't known to be missing. */
export const answersFrom = (dir: string, unknown: (url: string) => void = () => {}): typeof fetch => async (url) => {
  const place = placeOf(dir, String(url));
  if (!existsSync(place)) unknown(String(url));
  const kept = existsSync(place) ? readFileSync(place) : null;
  return kept?.length ? new Response(gunzipSync(kept)) : new Response("", { status: 404 });
};

const keptJson = async <T>(url: string, dir: string) => (await (await answersFrom(dir)(url)).json()) as T;

/** All that the branch will ask about a company; the number of own files. */
async function getOne({ symbol, splits }: Wanted, cik: number, dir: string): Promise<number> {
  await companyRecord(symbol, cik, splits);
  const number = String(cik).padStart(10, "0");
  const { filings } = await keptJson<{ filings: { recent: Filings } }>(`https://data.sec.gov/submissions/CIK${number}.json`, dir);
  const urls = filesWanted(cik, filings.recent, await keptJson<CompanyFacts>(`https://data.sec.gov/api/xbrl/companyfacts/CIK${number}.json`, dir));
  let had = 0;
  for (const url of urls) {
    had += await textOfOwnFile(url).then(() => 1, (error: unknown) => {
      if (error instanceof HttpError && error.status === 404) return 0;
      throw error;
    });
  }
  return had;
}

/** Which company each symbol is of at SEC: without the address it can't be asked again. */
type Numbers = Record<string, number>;
const NUMBERS = "numbers.json";

async function get(companies: Wanted[], dir: string): Promise<void> {
  mkdirSync(dir, { recursive: true });
  globalThis.fetch = keepAnswers(dir);
  const until = Date.now() + LONGEST, done = { companies: 0, files: 0, failed: 0 }, numbers: Numbers = {};
  for (const one of companies) {
    if (Date.now() > until) break;
    try {
      const cik = (await filingState(one.symbol))?.cik;
      if (!cik) continue;
      done.files += await getOne(one, cik, dir);
      done.companies++;
      numbers[one.symbol] = cik;
    } catch (error) {
      // Refused: not one more question.
      if (error instanceof HttpError && [403, 429].includes(error.status)) throw error;
      done.failed++;
    }
  }
  writeFileSync(join(dir, NUMBERS), JSON.stringify(numbers));
  console.log(`${companies.length} companies are named or lack earnings per share of a late period; asked about ${done.companies}, own files ${done.files}, failed ${done.failed}`);
}

/** Each company as the code in the folder `code` reads it. */
async function read(companies: Wanted[], dir: string, out: string, code: string): Promise<void> {
  const unknown = new Set<string>();
  let now = "";
  globalThis.fetch = answersFrom(dir, () => void unknown.add(now));
  const { companyRecord: recordOf } = (await import(resolve(code, "src/server/sec.ts"))) as { companyRecord: typeof companyRecord };
  const numbers = JSON.parse(readFileSync(join(dir, NUMBERS), "utf8")) as Numbers, lines: string[] = [], failed: string[] = [];
  for (const { symbol, splits } of companies) {
    const cik = numbers[symbol];
    if (!cik) continue;
    now = symbol;
    try {
      lines.push(JSON.stringify({ symbol, ...(await recordOf(symbol, cik, splits)) }));
    } catch {
      failed.push(symbol);
    }
  }
  writeFileSync(out, lines.join("\n") + "\n");
  const named = (list: string[]) => `${list.length}${list.length ? ` (${list.join(", ")})` : ""}`;
  console.log(`Read ${lines.length} of ${companies.length}; not asked about at SEC: ${named(companies.map((c) => c.symbol).filter((s) => !numbers[s]))}`);
  console.log(`failed: ${named(failed)}; asked for something that wasn't kept: ${named([...unknown])}`);
}

if (import.meta.main) {
  const [what, stored, dir, out, code] = process.argv.slice(2);
  if (!stored || !dir) throw new Error("Say what to do, the companies and the folder");
  const companies = wantedIn(new DatabaseSync(stored, { readOnly: true }), new Set((process.env.COMPANIES ?? "").split(/\s+/).filter(Boolean)));
  if (what === "get") await get(companies, dir);
  else if (what === "read" && out && code) await read(companies, dir, out, code);
  else throw new Error("get COMPANIES DIR, or read COMPANIES DIR OUT CODE");
}
