// For counting, before it goes in, what the number of shares on the cover of the newest report would change, or on those of
// the newest REPORTS: the figures per class of shares that SEC's collected data leaves out, taken from each report's own file. The app and the builds don't use it.
// With REPORTS=0 no report is read: only which companies have ceased to be a shell, and when they filed that and their newest report.
//   COMPANIES="V KKR" REPORTS=1 SEC_CONTACT=<address> DATA_DIR=<empty folder> node scripts/covers-count.ts OUT.jsonl
// The log is public: it gives counts and symbols, and never an error's own text.
import { writeFileSync } from "node:fs";
import { HttpError } from "../src/server/fetch.ts";
import { blocks, inside, ownFile } from "../src/server/filing-facts.ts";
import { askSec, filingState, textOfOwnFile } from "../src/server/sec.ts";

/** The build of the evening needs SEC for itself. */
const LONGEST = 40 * 60_000;
const REPORT = /^10-[KQ]T?$/;
/** The number on the cover, the average numbers in earnings per share, and those by class: which classes are worth the same. */
const WANTED = /<(dei|us-gaap):(EntityCommonStockSharesOutstanding|TradingSymbol|Security12[bg]Title|WeightedAverageNumberOf(?:Diluted)?SharesOutstanding(?:Basic)?|EarningsPerShare(?:Diluted|BasicAndDiluted|Basic))\s([^>]*[^>/])>\s*([^<]*?)\s*</g;

interface Filings { form: string[]; items: string[]; filingDate: string[]; reportDate: string[]; accessionNumber: string[]; primaryDocument: string[]; isInlineXBRL: number[] }

/** What a report's own file says of the company's shares: each figure with its period, and with the class or other part it is of. */
export function sharesIn(xml: string, cik: number) {
  const contexts = new Map(blocks(xml, "context").flatMap(([id, text]) => {
    if (Number(inside(text, "identifier")) !== cik) return [];
    const of = [...text.matchAll(/\bdimension="([^"]+)"[^>]*>\s*(?:<[^>]*>\s*)?([^<\s]*)/g)].map(([, axis, member]) => `${axis}=${member}`);
    return [[id, { of, start: inside(text, "startDate"), end: inside(text, "endDate") ?? inside(text, "instant") }] as const];
  }));
  return [...xml.matchAll(WANTED)].flatMap(([, , tag, attributes, value]) => {
    const context = contexts.get(/\bcontextRef="([^"]+)"/.exec(attributes!)?.[1] ?? "");
    return context && value ? [{ tag: tag!, ...context, value }] : [];
  });
}

/** The place in a company's list of filings of its newest report of a quarter or a year that has a file of its own. */
export const newestReport = ({ form, isInlineXBRL }: Pick<Filings, "form" | "isInlineXBRL">) => form.findIndex((name, i) => REPORT.test(name) && !!isInlineXBRL[i]);

/** The places of the newest so many of them, the newest first. */
export const newestReports = ({ form, isInlineXBRL }: Pick<Filings, "form" | "isInlineXBRL">, most: number) => form.flatMap((name, i) => (REPORT.test(name) && isInlineXBRL[i] ? [i] : [])).slice(0, most);

/** The day of the newest notice that a company is no longer a shell: item 5.06 of form 8-K. A blank check files it once its merger is done. */
export const ceasedShell = ({ form, items, filingDate }: Pick<Filings, "form" | "items" | "filingDate">): string | null =>
  filingDate.filter((_, i) => /^8-K(?:12B|12G3)?$/.test(form[i]!) && items[i]!.split(",").includes("5.06")).sort().at(-1) ?? null;

/** The figures of one company's newest reports, one after the other; none without such a report. For `most` 0 the one line of a former shell. */
async function* read(symbol: string, most: number) {
  const cik = (await filingState(symbol))?.cik;
  if (!cik) return;
  const list = (await (await askSec(`https://data.sec.gov/submissions/CIK${String(cik).padStart(10, "0")}.json`)).json()) as { filings: { recent: Filings } };
  const all = list.filings.recent, shellUntil = ceasedShell(all);
  if (!most && shellUntil) {
    const newest = all.form.findIndex((form) => REPORT.test(form));
    yield { symbol, cik, shellUntil, form: all.form[newest], filed: all.filingDate[newest], end: all.reportDate[newest] };
  }
  for (const i of newestReports(all, most)) {
    const accn = all.accessionNumber[i]!, xml = await textOfOwnFile(ownFile(cik, accn, all.primaryDocument[i]!).url);
    yield { symbol, cik, accn, form: all.form[i], filed: all.filingDate[i], end: all.reportDate[i], shares: sharesIn(xml, cik) };
  }
}

async function count(symbols: string[], most: number, out: string): Promise<void> {
  const until = Date.now() + LONGEST, lines: string[] = [], without: string[] = [], failed: string[] = [];
  let companies = 0;
  for (const symbol of symbols) {
    if (Date.now() > until) break;
    const before = lines.length;
    try {
      for await (const one of read(symbol, most)) lines.push(JSON.stringify(one));
      if (lines.length > before) companies++;
      else without.push(symbol);
    } catch (error) {
      // Refused: not one more question.
      if (error instanceof HttpError && [403, 429].includes(error.status)) break;
      failed.push(symbol);
    }
  }
  writeFileSync(out, lines.join("\n") + "\n");
  console.log(`${symbols.length} companies: ${lines.length} reports of ${companies} read, ${without.length} without ${most ? `a report (${without.join(", ")})` : "that notice"}, failed: ${failed.join(", ") || "none"}`);
}

if (import.meta.main) {
  const [out] = process.argv.slice(2), symbols = (process.env.COMPANIES ?? "").split(/\s+/).filter(Boolean), most = Number(process.env.REPORTS || 1);
  if (!out || !symbols.length || !(most >= 0 && most <= 9)) throw new Error("Give the file to write, the companies in COMPANIES, and 0 to 9 reports of each in REPORTS");
  await count(symbols, most, out);
}
