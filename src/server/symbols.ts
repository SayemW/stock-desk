// Every US-listed stock, from Nasdaq Trader's daily file.
import { cached, db } from "./db.ts";
import { politeClient } from "./fetch.ts";
import type { SymbolInfo } from "../shared/types.ts";

const get = politeClient(1000);
const EXCHANGES: Record<string, string> = { Q: "Nasdaq", N: "NYSE", A: "NYSE American", P: "NYSE Arca", Z: "Cboe", V: "IEX" };
/** Whether a listing is something other than a company's (or partnership's) own shares. */
function notStock(security: string): boolean {
  // An American depositary share stands for the foreign company's shares, whatever their kind.
  if (/\bamerican depositary (shares?|receipts?)/i.test(security)) return false;
  if (/\b(warrants?|rights?|notes|debentures?)\b/i.test(security)) return true;
  // A bank's debt that follows an index. The exchange doesn't mark it as a fund.
  if (/\bETNs?\b/.test(security)) return true;
  // Bonds, also those a trust has wrapped up in shares of its own. SEC knows them by the company that issued them.
  if (/\bmortgage bonds\b|\bSTRATS\b|\bCorTS\b|\bABS\b.*\bcerts\b|\basset-backed\b/i.test(security)) return true;
  // Not just "preferred": Preferred Bank's common stock is a stock.
  if (/\bpreference shares\b|\bpreferred (stock|shares?|securities|units?|class)\b|\bpreferred\b.*\bfund\b/i.test(security)) return true;
  // Partnerships' units are their shares; a blank-check company's unit is a bundle.
  return /\bunits?\b/i.test(security) && !/common units|depositary units|limited partner/i.test(security);
}

/** The exchange writes "American Depositary Shares", but also "Depository", "Depositary Receipts", "ADS", "Sponsored ADR", a bank's own "SNATS", or only what each stands for. */
function isReceipt(security: string): boolean {
  return /\bdeposit[ao]ry (shares?|receipts?)|\beach representing/i.test(security) || /\b(AD[RS]s?|SNATS)\b(?!-)/.test(security);
}

export function parseSymbols(file: string): SymbolInfo[] {
  const [head, ...lines] = file.trim().split(/\r?\n/);
  const columns = head!.split("|");
  const at = (cells: string[], name: string) => cells[columns.indexOf(name)] ?? "";
  return lines.flatMap((line) => {
    const cells = line.split("|");
    const symbol = at(cells, "Symbol");
    const security = at(cells, "Security Name").trim();
    if (at(cells, "Test Issue") !== "N" || at(cells, "ETF") === "Y" || !/^[A-Z]+(\.[A-Z])?$/.test(symbol)) return [];
    if (notStock(security)) return [];
    const name = security
      .replace(/\s+-\s+.*$/, "")
      .replace(/\s+(Class [A-Z] )?(Common Stock|Common Shares|Ordinary Shares|American Depositary Shares|Common Units|Depositary Units).*$/i, "")
      .replace(/(Inc\.|Corporation|Company) New$/, "$1");
    const receipt = isReceipt(security);
    const ordinary = !receipt && /\b(ordinary|common|registered|registry|voting) shares?\b/i.test(security);
    return [{ symbol, name, exchange: EXCHANGES[at(cells, "Listing Exchange")] ?? "", ...(receipt && { receipt }), ...(ordinary && { ordinary }) }];
  });
}

const LIST = "symbols:3";
/** The list as last read, by when it was fetched: it's asked for several times in most answers, and has thousands of stocks. */
let held: { at: number; list: SymbolInfo[] } | null = null;
const fetchedAt = () => Number(db.prepare("SELECT fetched_at FROM cache WHERE key = ?").get(LIST)?.fetched_at ?? 0);

export async function allSymbols(maxAge = 24 * 3_600_000): Promise<SymbolInfo[]> {
  const at = fetchedAt();
  if (held && held.at === at && Date.now() - at < maxAge) return held.list;
  const list = await cached(LIST, maxAge, async () => {
    const res = await get("https://www.nasdaqtrader.com/dynamic/SymDir/nasdaqtraded.txt");
    const found = parseSymbols(await res.text());
    if (found.length < 3000) throw new Error("The symbol file looks cut short");
    return found;
  });
  held = { at: fetchedAt(), list };
  return list;
}
