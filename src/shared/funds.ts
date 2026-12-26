// Looking up exchange-traded funds and notes beside the stocks.
import type { EtfsFile } from "./ready.ts";
import { MOST_FOUND, ranked } from "./search.ts";
import type { Etf, SymbolInfo } from "./types.ts";

/** There are hundreds on one index, and their names don't say which one people mean: these are traded the most. */
const FIRST = ("SPY QQQ VOO IVV VTI IWM DIA RSP SCHD VUG VTV QQQM VGT XLK XLF XLE XLV XLI XLY XLP XLU XLC XLB XLRE SMH SOXX XBI IBB IGV KRE GLD IAU SLV GDX USO UNG "
  + "TLT IEF SHY BND AGG LQD HYG BIL SGOV JEPI VNQ EEM VWO EFA VEA IEFA IEMG VXUS EWJ FXI KWEB INDA EWZ ARKK IBIT ETHA TQQQ SQQQ UPRO SPXL SPXU SH SDS SSO QLD SOXL SOXS TNA TZA UVXY VXX").split(" ");
const PLACE = new Map(FIRST.map((symbol, i) => [symbol, i]));
/** What people call an index that the fund on it doesn't name. */
const ALSO: Record<string, string[]> = { "nasdaq 100": ["QQQ", "QQQM"], "nasdaq-100": ["QQQ", "QQQM"], nasdaq100: ["QQQ", "QQQM"] };
/** So many of the lines are for funds where there are more stocks than lines. */
const KEPT_FREE = 4;

export const infoOf = ({ symbol, name, exchange }: Etf): SymbolInfo => ({ symbol, name, exchange, fund: /\bETNs?\b/.test(name) ? "ETN" : "ETF" });

const read = new WeakMap<EtfsFile, SymbolInfo[]>();
export function fundsIn(file: EtfsFile): SymbolInfo[] {
  const list = read.get(file) ?? file.symbols.map((symbol, i) => infoOf({ symbol, name: file.names[i]!, exchange: file.exchanges[i]! }));
  read.set(file, list);
  return list;
}

/** Stocks and funds together. Where both fit alike, the company is first. */
export function searchAll(stocks: readonly SymbolInfo[], funds: readonly SymbolInfo[], text: string, limit = MOST_FOUND): SymbolInfo[] {
  const place = ({ symbol }: SymbolInfo) => PLACE.get(symbol) ?? FIRST.length, called = text.trim().toLowerCase();
  const also = Object.entries(ALSO).flatMap(([name, symbols]) => (called.length > 5 && name.startsWith(called) ? symbols : []));
  // One that is found by its name only counts as if it began with it, where that is what people mean.
  const all = ranked(funds, text).filter(({ s }) => !also.includes(s.symbol));
  const found = [...funds.filter(({ symbol }) => also.includes(symbol)).map((s) => ({ s, r: 2 })), ...all.map(({ s, r }) => ({ s, r: r > 2 && PLACE.has(s.symbol) ? 2 : r }))]
    .sort((a, b) => a.r - b.r || place(a.s) - place(b.s));
  const companies = ranked(stocks, text).slice(0, limit - Math.min(found.length, KEPT_FREE));
  return [...companies, ...found.slice(0, limit - companies.length)].sort((a, b) => a.r - b.r).map(({ s }) => s);
}
