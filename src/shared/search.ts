// Finds stocks by what somebody types: a symbol, or the start of a name.
import type { SymbolInfo } from "./types.ts";

/** Names people still use for companies that have taken another. */
const ALSO: Record<string, string[]> = { google: ["GOOGL", "GOOG"], facebook: ["META"] };

const words = (text: string) => text.replace(/['’]/g, "").split(/[^a-z0-9]+/).filter(Boolean);

/** Names taken apart, as every letter typed goes through all of them. */
const apart = new WeakMap<SymbolInfo, { symbol: string; name: string; parts: string[] }>();
function partsOf(info: SymbolInfo) {
  const held = apart.get(info);
  if (held) return held;
  const name = info.name.toLowerCase(), parts = words(name);
  if (parts[0] === "the") parts.shift();
  const made = { symbol: info.symbol.toLowerCase(), name, parts };
  apart.set(info, made);
  return made;
}

/** What a list shows at most. */
export const MOST_FOUND = 12;

/** All that fit, the best first. A lower rank fits better. */
export function ranked(list: readonly SymbolInfo[], text: string): { s: SymbolInfo; r: number }[] {
  const q = text.trim().toLowerCase();
  if (!q) return [];
  // Without spaces and punctuation, so that "mcdonalds" and "jpmorgan" are found.
  const loose = words(q).join("");
  // Share classes are written BRK.B here, and elsewhere BRK-B or BRK/B.
  const ticker = q.replace(/[-/ ]/g, ".");
  const known = new Set(Object.entries(ALSO).flatMap(([name, symbols]) => (q.length >= 4 && name.startsWith(q) ? symbols : [])));
  const rank = (s: SymbolInfo) => {
    const { symbol, name, parts } = partsOf(s);
    if (symbol === q || symbol === ticker) return 0;
    if (symbol.startsWith(q)) return 1;
    if (name.startsWith(q) || known.has(s.symbol)) return 2;
    // Where in the name the words run on into what was typed.
    const at = loose ? parts.findIndex((_, i) => parts.slice(i).join("").startsWith(loose)) : -1;
    if (at === 0) return 2.5;
    if (name.includes(q)) return 3;
    return at > 0 ? 3.5 : 9;
  };
  return list
    .map((s) => ({ s, r: rank(s) }))
    .filter((x) => x.r < 9)
    .sort((a, b) => a.r - b.r || a.s.symbol.length - b.s.symbol.length || a.s.symbol.localeCompare(b.s.symbol));
}

export const search = (list: readonly SymbolInfo[], text: string, limit = MOST_FOUND): SymbolInfo[] => ranked(list, text).slice(0, limit).map((x) => x.s);
