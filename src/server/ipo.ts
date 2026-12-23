// The day a company went public by an IPO, from what it filed at SEC. The first day of trading alone
// doesn't tell: a spin-off, a direct listing and a move from another market have one too.
import { daysAfter, daysBetween } from "../shared/periods.ts";
import { db } from "./db.ts";
import { SEC_CONTACT } from "./config.ts";
import { askSec, filingState, tickerList } from "./sec.ts";

// `day` is null where there was no IPO, and `kind` says why.
db.exec("CREATE TABLE IF NOT EXISTS ipos (symbol TEXT PRIMARY KEY, first_trade TEXT NOT NULL, day TEXT, kind TEXT NOT NULL)");

export interface Filing { form: string; filed: string; url: string }

/** Prospectuses with the price in them: 424B1 and 424B4 by the book, but some file an IPO's as 424B3 or 424B5. 253G is that of a small offering (Regulation A). */
const PRICED = /^(424B[1345]|253G[123])$/;
/** What an offering to the public is registered with, a fund's too. */
const REGISTERED = /^([SF]-1|S-11|N-2|1-A)(\/A)?$/;
/** Filed on the evening before the first trade, or within two days after; some more for holidays. */
const NEAR = 5;
/** Some file one for the IPO and others for shares that holders may sell later. */
const AT_MOST = 4;

/** The prospectuses that may have been the IPO's, those nearest the first day of trading first, if there was a registration before it. */
export function pricedNear(filings: readonly Filing[], firstTrade: string): Filing[] {
  if (!filings.some((f) => REGISTERED.test(f.form) && f.filed <= firstTrade)) return [];
  const distance = (f: Filing) => Math.abs(daysBetween(f.filed, firstTrade));
  return filings.filter((f) => PRICED.test(f.form) && distance(f) <= NEAR).sort((x, y) => distance(x) - distance(y)).slice(0, AT_MOST);
}

const NAMED: Readonly<Record<string, string>> = { nbsp: " ", amp: "&", rsquo: "'", lsquo: "'", ldquo: '"', rdquo: '"', mdash: "-", ndash: "-" };
const plain = (html: string) => html.replace(/<(style|script|title|ix:header)\b[\s\S]*?<\/\1>/gi, " ").replace(/<[^>]*>/g, " ")
  .replace(/&#(\d+);/g, (_, n: string) => String.fromCodePoint(Number(n))).replace(/&#x([\da-f]+);/gi, (_, n: string) => String.fromCodePoint(parseInt(n, 16)))
  .replace(/&(\w+);/g, (_, name: string) => NAMED[name.toLowerCase()] ?? " ").replace(/[\u2018\u2019]/g, "'").replace(/\s+/g, " ");

/** How far the cover and the first words about the company reach. */
const COVER = 12_000;

/** In the order in which they count where a company's prospectuses differ. */
const KINDS = ["blank cheque", "IPO", "direct listing", "other market", "not said"] as const;
export type Kind = (typeof KINDS)[number];

const BLANK = /\bblank check company\b|\bspecial purpose acquisition\b/i;
/** Also where it's named only to say that this is none. */
const DIRECT = /\bour (?:proposed )?direct listing\b|\bunlike an (?:underwritten )?initial public offering\b|\bnot an? (?:underwritten )?initial public offering\b|\bnot (?:being )?underwritten by any\b/i;
/** Sayings of the offering itself. A resale beside an IPO speaks of "our initial public offering" too. */
const FIRST = new RegExp([
  String.raw`\b(?:this is|constitutes|this prospectus relates to) (?:an?|the|our) (?:firm commitment )?initial public offering\b`,
  String.raw`\b(?:prior to|before) (?:this|the|our) (?:initial public )?offering,? there (?:(?:has been|was|is) no|has not been an?y?) (?:established )?public (?:trading )?market\b`,
  String.raw`\bno public (?:trading )?market (?:currently )?exists\b`,
  String.raw`\bour first listed public offering\b`,
].join("|"), "i");
/** Its shares had a price already. */
const ELSEWHERE = /\bOTC(?:Q[BX]| Pink| Markets)\b|\blast reported (?:sales?|closing) price\b/i;

/** What the first pages of a prospectus say it is. */
export function kindOf(html: string): Kind {
  const text = plain(html), cover = text.slice(0, COVER);
  if (BLANK.test(cover)) return "blank cheque";
  if (DIRECT.test(cover)) return "direct listing";
  if (FIRST.test(cover) && !ELSEWHERE.test(cover)) return "IPO";
  if (ELSEWHERE.test(cover)) return "other market";
  // Some covers are only a picture; the risks say it too.
  return FIRST.test(text) ? "IPO" : "not said";
}

interface Columns { form: string[]; filingDate: string[]; accessionNumber: string[]; primaryDocument: string[] }
interface Submissions { filings: { recent: Columns; files: { name: string; filingFrom: string; filingTo: string }[] } }

const ask = async <T>(name: string) => (await (await askSec(`https://data.sec.gov/submissions/${name}`)).json()) as T;

/** Registrations come up to two years before the first trade. */
const BEFORE = 730;

/** All it filed about that time, also where that's no longer among its latest. */
async function filingsAbout(cik: number, day: string): Promise<Filing[]> {
  const { filings: { recent, files } } = await ask<Submissions>(`CIK${String(cik).padStart(10, "0")}.json`);
  const older = files.filter((f) => daysBetween(f.filingTo, day) < BEFORE && daysBetween(day, f.filingFrom) < NEAR);
  const parts = [recent, ...await Promise.all(older.map((f) => ask<Columns>(f.name)))];
  return parts.flatMap((p) => p.form.map((form, i) => ({
    form, filed: p.filingDate[i]!, url: `https://www.sec.gov/Archives/edgar/data/${cik}/${p.accessionNumber[i]!.replaceAll("-", "")}/${p.primaryDocument[i]!}`,
  })));
}

export interface Ipo { day: string | null; kind: Kind | "no priced prospectus" | "not found at SEC" }

/** The day of the IPO, or why it had none. */
export async function ipoOf(cik: number, firstTrade: string): Promise<Ipo> {
  const priced = pricedNear(await filingsAbout(cik, firstTrade), firstTrade);
  if (!priced.length) return { day: null, kind: "no priced prospectus" };
  const said = new Set(await Promise.all(priced.map(async (f) => kindOf(await (await askSec(f.url)).text()))));
  const kind = KINDS.find((k) => said.has(k))!;
  return { day: kind === "IPO" ? firstTrade : null, kind };
}

export interface Listed { symbol: string; firstTrade: string }
export type Look = (listed: Listed) => Promise<Ipo>;

const atSec: Look = async ({ symbol, firstTrade }) => {
  const state = await filingState(symbol);
  return state ? ipoOf(state.cik, firstTrade) : { day: null, kind: "not found at SEC" };
};

/** Without SEC's list of companies most would seem unknown there, and that would be kept. */
export const canLookUp = async (list: () => Promise<object | null> = tickerList, contact = SEC_CONTACT): Promise<boolean> => !contact || !!(await list().catch(() => null));

/** How long after the first trade a prospectus, or the company itself, may still be missing at SEC. */
const SETTLED = 14;
/** SEC refuses everything for a while once it has had enough, so more in a row than this are no accident. */
const IN_A_ROW = 10;

/** Looks up those not known yet, and gives how many failed; what was found is kept, so the next run asks for the rest. */
export async function findIpos(listed: readonly Listed[], today: string, look: Look = atSec): Promise<{ failed: number; left: number }> {
  const known = new Map(db.prepare("SELECT symbol, first_trade, day FROM ipos").all().map((r) => [r.symbol, r]));
  const wanted = listed.filter(({ symbol, firstTrade }) => {
    const row = known.get(symbol);
    // Another first day means that the symbol is another company's now.
    return row?.first_trade !== firstTrade || (!row.day && daysBetween(firstTrade, today) <= SETTLED);
  });
  // What is kept there is the other company's, so it mustn't stay if this look fails.
  const drop = db.prepare("DELETE FROM ipos WHERE symbol = ? AND first_trade != ?");
  for (const { symbol, firstTrade } of wanted) drop.run(symbol, firstTrade);
  const keep = db.prepare("INSERT OR REPLACE INTO ipos VALUES (?, ?, ?, ?)");
  let failed = 0, inARow = 0, done = 0;
  for (const one of wanted) {
    if (inARow >= IN_A_ROW) break;
    done++;
    try {
      const { day, kind } = await look(one);
      keep.run(one.symbol, one.firstTrade, day, kind);
      inARow = 0;
    } catch {
      // Without the error's text, which might hold the address.
      failed++;
      inARow++;
    }
  }
  return { failed, left: wanted.length - done };
}

/** How far back IPOs are looked for. */
const YEARS = 3;
export const recentSince = (today: string) => daysAfter(today, -YEARS * 366);

/** The days of IPOs among these stocks, by symbol. */
export const ipoDays = (symbols: Iterable<string>): Record<string, string> => {
  const wanted = new Set(symbols);
  return Object.fromEntries(storedIpos().flatMap(({ symbol, day }) => (day && wanted.has(symbol) ? [[symbol, day]] : [])));
};

export const storedIpos = () => db.prepare("SELECT symbol, first_trade AS firstTrade, day, kind FROM ipos ORDER BY symbol").all() as unknown as (Listed & Ipo)[];
