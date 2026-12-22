// Every US-listed stock, from Nasdaq Trader's daily file.
import { cached } from "./db.ts";
import { politeClient } from "./fetch.ts";
import type { SymbolInfo } from "../shared/types.ts";

const get = politeClient(1000);
const EXCHANGES: Record<string, string> = { Q: "Nasdaq", N: "NYSE", A: "NYSE American", P: "NYSE Arca", Z: "Cboe", V: "IEX" };
/** Whether a listing is something other than a company's (or partnership's) own shares. */
function notStock(security: string): boolean {
  // An American depositary share stands for the foreign company's shares, whatever their kind.
  if (/\bamerican depositary (shares?|receipts?)/i.test(security)) return false;
  if (/\b(warrants?|rights?|notes|debentures?)\b/i.test(security)) return true;
  // Not just "preferred": Preferred Bank's common stock is a stock.
  if (/\bpreferred (stock|shares?|securities|units?|class)\b|\bpreferred\b.*\bfund\b/i.test(security)) return true;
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

export function allSymbols(maxAge = 24 * 3_600_000): Promise<SymbolInfo[]> {
  return cached("symbols:3", maxAge, async () => {
    const res = await get("https://www.nasdaqtrader.com/dynamic/SymDir/nasdaqtraded.txt");
    const list = parseSymbols(await res.text());
    if (list.length < 3000) throw new Error("The symbol file looks cut short");
    return list;
  });
}

/** Names people still use for companies that have taken another. */
const ALSO: Record<string, string[]> = { google: ["GOOGL", "GOOG"], facebook: ["META"] };

const words = (text: string) => text.replace(/['’]/g, "").split(/[^a-z0-9]+/).filter(Boolean);

export function search(list: SymbolInfo[], text: string, limit = 12): SymbolInfo[] {
  const q = text.trim().toLowerCase();
  if (!q) return [];
  // Without spaces and punctuation, so that "mcdonalds" and "jpmorgan" are found.
  const loose = words(q).join("");
  // Share classes are written BRK.B here, and elsewhere BRK-B or BRK/B.
  const ticker = q.replace(/[-/ ]/g, ".");
  const known = new Set(Object.entries(ALSO).flatMap(([name, symbols]) => (q.length >= 4 && name.startsWith(q) ? symbols : [])));
  const rank = (s: SymbolInfo) => {
    const symbol = s.symbol.toLowerCase();
    const name = s.name.toLowerCase();
    if (symbol === q || symbol === ticker) return 0;
    if (symbol.startsWith(q)) return 1;
    if (name.startsWith(q) || known.has(s.symbol)) return 2;
    const parts = words(name);
    if (parts[0] === "the") parts.shift();
    // Where in the name the words run on into what was typed.
    const at = loose ? parts.findIndex((_, i) => parts.slice(i).join("").startsWith(loose)) : -1;
    if (at === 0) return 2.5;
    if (name.includes(q)) return 3;
    return at > 0 ? 3.5 : 9;
  };
  return list
    .map((s) => ({ s, r: rank(s) }))
    .filter((x) => x.r < 9)
    .sort((a, b) => a.r - b.r || a.s.symbol.length - b.s.symbol.length || a.s.symbol.localeCompare(b.s.symbol))
    .slice(0, limit)
    .map((x) => x.s);
}
