// Company figures from SEC filings.
import { SEC_CONTACT, USER_AGENT } from "./config.ts";
import { cached } from "./db.ts";
import { HttpError, politeClient } from "./fetch.ts";
import { financials, type CompanyFacts } from "./financials.ts";
import { allSymbols } from "./symbols.ts";
import type { Financials, Split } from "../shared/types.ts";

// SEC allows ten requests a second.
const get = politeClient(150, SEC_CONTACT ? `${USER_AGENT} ${SEC_CONTACT}` : USER_AGENT);
const HOUR = 3_600_000;
const json = async <T>(url: string) => (await (await get(url)).json()) as T;
const pad = (cik: number) => String(cik).padStart(10, "0");

interface Filings {
  form: string[];
  filingDate: string[];
  items: string[];
}
interface Submissions {
  tickers: string[];
  filings: { recent: Filings };
}

const submissions = (cik: number) =>
  cached(`submissions:${cik}`, 6 * HOUR, async () => {
    const all = await json<Submissions>(`https://data.sec.gov/submissions/CIK${pad(cik)}.json`);
    const { form, filingDate, items } = all.filings.recent;
    const announcements = form.flatMap((f, i) => (f === "8-K" && items[i]!.includes("2.02") ? [filingDate[i]!] : []));
    return { tickers: all.tickers, announcements: announcements.sort() };
  });

export function companyKey(name: string): string {
  return name
    .toLowerCase()
    .replace(/\/.*$/, "")
    .replace(/&/g, "and")
    .replace(/[.']/g, "") // "N.V." is one word,
    .replace(/[^a-z0-9]+/g, " ") // but "Networks,Inc" is two.
    .replace(/\b(the|inc|incorporated|corp|corporation|co|company|ltd|limited|plc|holdings?|group|nv|sa|ag)\b/g, "")
    .replace(/\s+/g, "");
}

/** Company numbers by name, from the filers of one balance-sheet figure in recent quarters. */
const filersByName = () =>
  cached("sec:filers:2", 7 * 24 * HOUR, async () => {
    const names: Record<string, number[]> = {};
    const now = new Date();
    for (let back = 1; back <= 4; back++) {
      const q = new Date(Date.UTC(now.getUTCFullYear(), Math.floor(now.getUTCMonth() / 3) * 3 - 3 * back));
      const frame = `CY${q.getUTCFullYear()}Q${q.getUTCMonth() / 3 + 1}I`;
      // Foreign companies mostly file under the international (IFRS) names.
      for (const taxonomy of ["us-gaap", "ifrs-full"]) {
        const url = `https://data.sec.gov/api/xbrl/frames/${taxonomy}/Assets/USD/${frame}.json`;
        const answer = await json<{ data: { cik: number; entityName: string }[] }>(url).catch((error) => {
          if (error instanceof HttpError && error.status === 404) return { data: [] };
          throw error;
        });
        for (const { cik, entityName } of answer.data) {
          const list = (names[companyKey(entityName)] ??= []);
          if (!list.includes(cik)) list.push(cik);
        }
      }
    }
    return names;
  });

/** SEC's own ticker list; it wants a contact address, so null without one. */
const tickerList = () =>
  cached("sec:tickers", 24 * HOUR, async () => {
    try {
      const all = await json<Record<string, { cik_str: number; ticker: string }>>(
        "https://www.sec.gov/files/company_tickers.json",
      );
      return Object.fromEntries(Object.values(all).map((c) => [c.ticker, c.cik_str]));
    } catch (error) {
      if (error instanceof HttpError && error.status === 403) return null;
      throw error;
    }
  });

/** The company's SEC number, or null if it can't be told for certain. */
async function findCik(symbol: string): Promise<number | null> {
  const ticker = symbol.replace(".", "-");
  const listed = SEC_CONTACT ? await tickerList() : null;
  if (listed?.[ticker]) return listed[ticker];
  const name = (await allSymbols()).find((s) => s.symbol === symbol)?.name;
  if (!name) return null;
  // A name only suggests a company; its filings record must list the ticker too.
  for (const cik of ((await filersByName())[companyKey(name)] ?? []).slice(0, 5)) {
    if ((await submissions(cik)).tickers.includes(ticker)) return cik;
  }
  return null;
}

const NOT_FOUND: Financials = {
  quarters: [],
  years: [],
  note: "Couldn't match this stock to a company at SEC. Starting with SEC_CONTACT set to your email address may help (see the README). Companies that report in other currencies aren't handled yet.",
};

export async function companyFinancials(symbol: string, splits: Split[]): Promise<Financials> {
  // The number is remembered for a week; a miss for an hour.
  let cik = await cached(`cik:${symbol}`, 7 * 24 * HOUR, () => findCik(symbol));
  if (cik === null) cik = await cached(`cik:${symbol}`, HOUR, () => findCik(symbol));
  if (cik === null) return NOT_FOUND;
  const facts = await cached(`facts:${cik}`, 12 * HOUR, async () => {
    try {
      return await json<CompanyFacts>(`https://data.sec.gov/api/xbrl/companyfacts/CIK${pad(cik)}.json`);
    } catch (error) {
      if (error instanceof HttpError && error.status === 404) return {};
      throw error;
    }
  });
  return financials(facts, splits, (await submissions(cik)).announcements);
}
