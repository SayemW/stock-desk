// For checking a row of a table made by hand: what a company's newest report and its last yearly one say of a class of its
// shares, or of anything else named. The app and the builds don't use it.
//   ASK="DKNG: Class B; ACN: held by the registrant" SEC_CONTACT=<address> DATA_DIR=<empty folder> node scripts/report-words.ts
// The log is public: it gives sentences of public reports, and never an error's own text.
import { HttpError } from "../src/server/fetch.ts";
import { askSec, filingState } from "../src/server/sec.ts";
import { newestReport } from "./covers-count.ts";

const MOST = 10, LONGEST = 600;
/** What a share gives its holder, or why it isn't one that counts. */
const RIGHTS = /economic|dividend|distribution|liquidat|participat|earnings|\bvot|escrow|treasury|held by|exchange|convert/i;
const SPACE = /&nbsp;|&#160;|&#xa0;|\s+/gi;
const SIGNS: Record<string, string> = { "&amp;": "&", "&#8220;": '"', "&#8221;": '"', "&#8217;": "'", "&#8212;": "-", "&#8211;": "-", "&#8209;": "-", "&#x2011;": "-", "&quot;": '"' };

/** The sentences of a page that have the words and speak of rights, each once; those on a share in the company first. */
export function sentencesWith(html: string, words: string): string[] {
  // A line of the file can end within a sentence.
  const text = html.replace(/<(style|script|ix:header)\b.*?<\/\1>/gis, " ").replace(/\s+/g, " ").replace(/<\/(?:p|div|td|tr|li|h\d)>/gi, "\n").replace(/<[^>]*>/g, "");
  const plain = text.replace(/&[#\w]+;/g, (sign) => SIGNS[sign.toLowerCase()] ?? (/&(nbsp|#160|#xa0);/i.test(sign) ? " " : sign)).replaceAll("\u2011", "-");
  // A line that begins like a command to GitHub's runner stays text.
  const all = plain.split(/\n|(?<=[.;])\s+(?=[A-Z("])/).map((s) => s.replace(/::|##\[/g, " ").replace(SPACE, " ").trim());
  const has = new RegExp(words.trim().replace(/[.*+?^${}()|[\]\\]/g, "\\$&").replace(/\s+/g, "[\\s-]+") + "(?![\\w])", "i");
  const found = [...new Set(all.filter((s) => has.test(s) && RIGHTS.test(s)))];
  const weight = (s: string) => (/economic|participat|dividend|escrow|held by|treasury/i.test(s) ? 0 : 1);
  return found.sort((a, b) => weight(a) - weight(b)).slice(0, MOST).map((s) => (s.length > LONGEST ? `${s.slice(0, LONGEST)} ...` : s));
}

/** "DKNG: Class B; ACN: held by": which company, and which words. */
export const asked = (text: string) => text.split(";").flatMap((one) => { const [, symbol, words] = /^\s*([A-Z.]+)\s*:\s*(\S.*?)\s*$/.exec(one) ?? []; return symbol && words ? [{ symbol, words }] : []; });

interface Filings { form: string[]; filingDate: string[]; accessionNumber: string[]; primaryDocument: string[]; isInlineXBRL: number[] }

async function say({ symbol, words }: { symbol: string; words: string }): Promise<void> {
  const cik = (await filingState(symbol))?.cik;
  if (!cik) return console.log(`\n${symbol}: no number at SEC`);
  const list = (await (await askSec(`https://data.sec.gov/submissions/CIK${String(cik).padStart(10, "0")}.json`)).json()) as { filings: { recent: Filings } };
  const all = list.filings.recent, newest = newestReport(all), yearly = all.form.findIndex((form) => /^10-KT?$/.test(form));
  for (const i of new Set([newest, yearly].filter((at) => at >= 0))) {
    const url = `https://www.sec.gov/Archives/edgar/data/${cik}/${all.accessionNumber[i]!.replaceAll("-", "")}/${all.primaryDocument[i]!}`;
    const found = sentencesWith(await (await askSec(url, 120_000)).text(), words);
    console.log(`\n${symbol}, "${words}", ${all.form[i]} filed ${all.filingDate[i]}: ${url}\n${found.map((s) => `- ${s}`).join("\n") || "- nothing"}`);
  }
}

if (import.meta.main) {
  const all = asked(process.env.ASK ?? "");
  if (!all.length) throw new Error("Give the companies and the words in ASK");
  for (const one of all) {
    try {
      await say(one);
    } catch (error) {
      console.log(`\n${one.symbol}: failed`);
      // Refused: not one more question.
      if (error instanceof HttpError && [403, 429].includes(error.status)) break;
    }
  }
}
