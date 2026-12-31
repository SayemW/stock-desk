// Every US-listed stock, and by themselves the funds that trade like one, from Nasdaq Trader's daily file.
import { cached, db } from "./db.ts";
import { politeClient } from "./fetch.ts";
import type { Etf, SymbolInfo } from "../shared/types.ts";

const get = politeClient(1000);
const EXCHANGES: Record<string, string> = { Q: "Nasdaq", N: "NYSE", A: "NYSE American", P: "NYSE Arca", Z: "Cboe", V: "IEX" };
/** A bank's debt that follows an index. The exchange doesn't mark it as a fund. */
const isNote = (security: string) => /\bETNs?\b/.test(security);

/** Units that are a company's own shares: "AllianceBernstein Holding L.P. Units", "PermRock Royalty Trust Units of Beneficial Interest", "Belpointe PREP, LLC Class A Units". */
const OWN_UNITS = /common units|depositary units|limited partner|\bunits of beneficial interest\b|(\bL\.?P\.?|\bLLC|\btrust)(\s+class [a-z])?\s+units$/i;

/** Whether a listing is something other than a company's (or partnership's) own shares. */
function notStock(security: string): boolean {
  if (isNote(security) || /\bwarrants? to purchase\b/i.test(security)) return true;
  // An American depositary share stands for the foreign company's shares, whatever their kind.
  if (/\bamerican depositary (shares?|receipts?)/i.test(security) || /\bAD[RS]s?\b(?!-)/.test(security)) return false;
  if (/\b(warrants?|rights?|notes|debentures?)\b/i.test(security)) return true;
  // Bonds, also those a trust has wrapped up in shares of its own. SEC knows them by the company that issued them.
  if (/\bmortgage bonds\b|\bSTRATS\b|\bCorTS\b|\bABS\b.*\bcerts\b|\basset-backed\b/i.test(security)) return true;
  // Not just "preferred": Preferred Bank's common stock is a stock.
  if (/\bpreference shares\b|\bpreferred (stock|shares?|securities|units?|class)\b|\bpreferred\b.*\bfund\b/i.test(security)) return true;
  // A blank-check company's unit is a bundle, and so is a big company's "Corporate Unit".
  return /\bunits?\b/i.test(security) && !OWN_UNITS.test(security);
}

/**
 * A line that trades for some days before the shares themselves are given out. The symbol says so, by the fifth letter V at
 * Nasdaq and by .V or .Z at the other exchanges, and so do the words. Either alone won't do: CEG and SNDK are still called
 * "When-Issued" long after, and MKC.V are McCormick's voting shares.
 */
const isWhenIssued = (symbol: string, security: string): boolean =>
  /^[A-Z]{4}V$|\.[VZ]$/.test(symbol) && /\bwhen[- ](issued|distributed)\b/i.test(security);

/** The exchange writes "American Depositary Shares", but also "Depository", "Depositary Receipts", "ADS", "Sponsored ADR", a bank's own "SNATS", or only what each stands for. */
function isReceipt(security: string): boolean {
  return /\bdeposit[ao]ry (shares?|receipts?)|\beach representing/i.test(security) || /\b(AD[RS]s?|SNATS)\b(?!-)/.test(security);
}

interface Listing { symbol: string; security: string; exchange: string; isEtf: boolean }

/** All that trades under a symbol we can write, but the exchanges' own trials. */
function listings(file: string): Listing[] {
  const [head, ...lines] = file.trim().split(/\r?\n/);
  const columns = head!.split("|");
  return lines.flatMap((line) => {
    const cells = line.split("|"), at = (name: string) => cells[columns.indexOf(name)] ?? "";
    const symbol = at("Symbol");
    if (at("Test Issue") !== "N" || !/^[A-Z]+(\.[A-Z])?$/.test(symbol)) return [];
    return [{ symbol, security: at("Security Name").trim(), exchange: EXCHANGES[at("Listing Exchange")] ?? "", isEtf: at("ETF") === "Y" }];
  });
}

/** Their names nearly as they're written: the exchange's file has a question mark for the sign of "3×", and "1a??10" for "1–10". */
const fundName = (security: string) => security.replace(/\s+/g, " ").replace(/^Common (Shares|Units) of Beneficial Interest of /, "").replace(/(\d)\?(?= |$)/g, "$1x").replace(/(\d)a\?\?(?=\d)/g, "$1–");

/** Funds and ETNs. Eaton has the symbol ETN, but not in its name. */
export const parseEtfs = (file: string): Etf[] =>
  listings(file).filter((l) => l.isEtf || isNote(l.security)).map(({ symbol, security, exchange }) => ({ symbol, name: fundName(security), exchange }));

export function parseSymbols(file: string): SymbolInfo[] {
  return listings(file).flatMap(({ symbol, security, exchange, isEtf }) => {
    if (isEtf || notStock(security) || isWhenIssued(symbol, security)) return [];
    const name = security
      .replace(/\s+-\s+.*$/, "")
      .replace(/\s+(Class [A-Z] )?(Common Stock|Common Shares|Ordinary Shares|American Depositary Shares|Common Units|Depositary Units).*$/i, "")
      .replace(/\s+((Class [A-Z] )?Units( of Beneficial Interest)?|ADR \(each representing.*)$/i, "")
      .replace(/(Inc\.|Corporation|Company) New$/, "$1");
    const receipt = isReceipt(security);
    const ordinary = !receipt && /\b(ordinary|common|registered|registry|voting) shares?\b/i.test(security);
    return [{ symbol, name, exchange, ...(receipt && { receipt }), ...(ordinary && { ordinary }) }];
  });
}

const LIST = "symbols:3", ETFS = "etfs:1";
const fetchFile = async () => (await get("https://www.nasdaqtrader.com/dynamic/SymDir/nasdaqtraded.txt")).text();

/** The list as last read, by when it was fetched: it's asked for several times in most answers, and has thousands of stocks. */
let held: { at: number; list: SymbolInfo[] } | null = null;
const fetchedAt = () => Number(db.prepare("SELECT fetched_at FROM cache WHERE key = ?").get(LIST)?.fetched_at ?? 0);

export async function allSymbols(maxAge = 24 * 3_600_000): Promise<SymbolInfo[]> {
  const at = fetchedAt();
  if (held && held.at === at && Date.now() - at < maxAge) return held.list;
  const list = await cached(LIST, maxAge, async () => {
    const file = await fetchFile(), found = parseSymbols(file), etfs = parseEtfs(file);
    if (found.length < 3000) throw new Error("The symbol file looks cut short");
    // They come with it, so they needn't be asked for by themselves.
    if (etfs.length) db.prepare("INSERT OR REPLACE INTO cache VALUES (?, ?, ?)").run(ETFS, JSON.stringify(etfs), Date.now());
    return found;
  });
  held = { at: fetchedAt(), list };
  return list;
}

/**
 * The exchange-traded funds, to be looked up and charted. Whatever rates, ranks, screens or counts goes by `allSymbols`,
 * so nothing they do can move a stock's number.
 */
export const allEtfs = (maxAge = 24 * 3_600_000): Promise<Etf[]> => cached(ETFS, maxAge, async () => {
  const found = parseEtfs(await fetchFile());
  if (found.length < 1000) throw new Error("The symbol file looks cut short");
  return found;
});
