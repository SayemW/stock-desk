// One question to SEC, for a few companies abroad: which of their reports of this year are marked as having data, does
// SEC's collected data have them, and if not, does the report's own file? The app and the builds don't use it.
//   DATA_DIR=<empty folder> SEC_CONTACT=<address> node scripts/interim-look.ts
// The log is public: symbols, forms, days, yes and no. Never a figure, an address or an error's own text.
import { ACCOUNTS, type CompanyFacts } from "../src/server/facts.ts";
import { factsIn, ownFile } from "../src/server/filing-facts.ts";
import { askSec, fetchFacts, filingState, textOfOwnFile } from "../src/server/sec.ts";
import { daysBetween } from "../src/shared/periods.ts";

/** Two whose quarters end in January 2026 or before, one that files each quarter, one that has June 2026, and one whose newest year is missing. */
const ASKED = ["BMO", "AZN", "FMS", "BORR", "BBD"];
const SINCE = "2026-01-01";
/** So many own files of a company, the newest first: they have some megabytes each. */
const MOST_FILES = 3;
/** Older parts of a company's list, of a thousand filings each: banks file some thousand a year for the notes they sell. */
const MOST_PARTS = 12;

/** SEC's list of a company's filings, by columns. */
export type Page = Record<"form" | "accessionNumber" | "filingDate" | "reportDate" | "primaryDocument" | "isXBRL" | "isInlineXBRL", (string | number)[]>;
interface Submissions { filings: { recent: Page; files: { name: string; filingTo: string }[] } }
export interface Interim { form: string; accn: string; filed: string; about: string; document: string; isMarked: boolean }

export const reportsIn = (page: Page, since = SINCE): Interim[] => page.form.flatMap((form, i) => {
  const [accn, filed, about, document] = (["accessionNumber", "filingDate", "reportDate", "primaryDocument"] as const).map((c) => String(page[c][i] ?? "")) as [string, string, string, string];
  return /^(6-K|20-F|40-F)/.test(String(form)) && filed >= since ? [{ form: String(form), accn, filed, about, document, isMarked: !!(page.isXBRL[i] || page.isInlineXBRL[i]) }] : [];
});

/** The newest period of each length that a report has accounts for, like "3 months to 2026-06-30"; none if the data hasn't the report. */
export function periodsOf(data: CompanyFacts, accn: string): string[] {
  const newest = new Map<number, string>();
  for (const { units } of ACCOUNTS.flatMap((names) => Object.values(data.facts?.[names] ?? {}))) for (const fact of Object.values(units).flat()) {
    if (fact.accn !== accn || !fact.start) continue;
    const months = Math.round(daysBetween(fact.start, fact.end) / 30.4);
    if ([3, 6, 9, 12].includes(months) && fact.end > (newest.get(months) ?? "")) newest.set(months, fact.end);
  }
  return [...newest].sort(([a], [b]) => a - b).map(([months, end]) => `${months} months to ${end}`);
}

const said = (periods: string[]) => (periods.length ? `yes, ${periods.join(", ")}` : "no period of it");
const json = async <T>(url: string) => (await (await askSec(url)).json()) as T;

async function allReports(cik: number): Promise<Interim[]> {
  const base = "https://data.sec.gov/submissions/", { filings } = await json<Submissions>(`${base}CIK${String(cik).padStart(10, "0")}.json`);
  const older = filings.files.filter((f) => f.filingTo >= SINCE && /^CIK[\w-]+\.json$/.test(f.name)), found = reportsIn(filings.recent);
  for (const { name } of older.slice(0, MOST_PARTS)) found.push(...reportsIn(await json<Page>(base + name)));
  console.log(`  Its list has ${older.length} older parts that reach into ${SINCE.slice(0, 4)}${older.length > MOST_PARTS ? `, ${MOST_PARTS} of them read` : ""}; the first alone begins ${filings.recent.filingDate.at(-1)}`);
  return found;
}

async function inOwnFile(cik: number, { accn, document, form, filed }: Interim): Promise<string> {
  try {
    return said(periodsOf(factsIn(await textOfOwnFile(ownFile(cik, accn, document).url), cik, { accn, form, filed }), accn));
  } catch {
    return "can't be had";
  }
}

async function look(symbol: string): Promise<void> {
  console.log(symbol);
  const cik = (await filingState(symbol))?.cik;
  if (!cik) return console.log("  not found at SEC");
  const reports = await allReports(cik), marked = reports.filter((r) => r.isMarked), data = await fetchFacts(cik);
  console.log(`  ${reports.length} reports since ${SINCE}, ${marked.length} marked as having data`);
  let files = 0;
  for (const report of marked) {
    const collected = periodsOf(data, report.accn);
    const own = collected.length || files >= MOST_FILES ? "" : `; its own file: ${(files++, await inOwnFile(cik, report))}`;
    console.log(`  ${report.form} filed ${report.filed}, about ${report.about || "no day"}; collected data: ${said(collected)}${own}`);
  }
  // Should the mark be missing, the collected data can have one all the same.
  const others = reports.filter((r) => !r.isMarked && periodsOf(data, r.accn).length);
  console.log(`  not marked, but in the collected data: ${others.length}`);
}

if (import.meta.main) for (const symbol of ASKED) await look(symbol).catch(() => {
  console.log("  stopped on an error");
  process.exitCode = 1;
});
