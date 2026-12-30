// Which listings are shares of a company, foreign ones included. Every stock is rated against these;
// funds, notes and blank-check companies move for other reasons, so they aren't compared with.
import type { SymbolInfo } from "./types.ts";

/** What the strength ratings need to know of the listed stocks besides their prices. */
export interface Listed {
  /** Those that are a company's shares, which all are rated against. */
  companies: ReadonlySet<string>;
  /** Blank-check companies: they hold cash until they buy a business, so their strength says nothing. */
  blankChecks: ReadonlySet<string>;
  /** Shares outstanding, where known. */
  outstanding: ReadonlyMap<string, number>;
  /** Each one's first day of trading. One that isn't in it has none at the source. */
  begun?: ReadonlyMap<string, string>;
}

/** SEC's industry code for blank-check companies. */
const BLANK_CHECK = "6770";
const BLANK_NAME = /\bacquisition (corp|co)\b|\bacquisition corporation\b|\bacquisition company\b/i;

/** Notes and bonds that trade like stocks. */
const NOTE = /\bETNs?\b|\bETRACS\b|\biPath\b|\bMicroSectors\b|\bdue\b|\bfirst mortgage\b|\bcollateral trust\b|\bABS\b|\bZONES\b|\bcapital trust\b|\d%|\bfixed-income securities\b|\bSTRATS\b|\bCorTS\b/i;
const FUND = /\bfunds?\b|\bmunicipals?\b|\btrust\b|\bterm\b|\bnuveen\b|\beaton vance\b|\bgabelli\b|\bblackrock\b|\bGAMCO\b|\bvirtus\b|\bvoya\b|\bcalamos\b|\bneuberger\b/i;
/** Trusts that own a business or its royalties. */
const NOT_A_FUND = /\broyal(i?ty|ties)\b|\bhospitality\b|\bproperty trust\b|\bbank\b/i;
/** Closed-end funds whose names don't say so. */
const FUNDS = new Set([
  "ASA", "BANX", "CET", "DXYZ", "EARN", "ECC", "EIC", "FSCO", "GAIN", "GAM", "HQH", "HQL", "MCI", "MPV",
  "OCCI", "OXLC", "PDCC", "PYT", "SAR", "SOR", "SPMC", "TY", "TYG",
]);

export const isBlankCheck = (name: string, sic: string | undefined) => sic === BLANK_CHECK || BLANK_NAME.test(name);

/**
 * `sic` is the company's industry code at SEC: "" where SEC has the company but no code, which is how
 * it lists business development companies, and undefined for one we don't have from SEC. Those are
 * mostly foreign companies and closed-end funds, which only their names tell apart.
 */
export function isCompanyShare({ symbol, name }: Pick<SymbolInfo, "symbol" | "name">, sic: string | undefined): boolean {
  if (sic === "" || isBlankCheck(name, sic)) return false;
  if (sic !== undefined) return true;
  if (FUNDS.has(symbol) || NOTE.test(name)) return false;
  return !FUND.test(name) || NOT_A_FUND.test(name);
}

/**
 * Nasdaq marks a company's warrants and preferred shares with a fifth letter, W or P, after the
 * symbol of its stock. The names in the list don't always say so.
 */
export function isOtherShare(symbol: string, listed: ReadonlySet<string>): boolean {
  return /^[A-Z]{4}[PW]$/.test(symbol) && listed.has(symbol.slice(0, 4));
}
