// The saved screens, as they are kept.
import { PATTERN_MEASURE, PATTERNS } from "../shared/patterns.ts";
import type { Rule } from "../shared/measure-types.ts";
import { MAX_RULES } from "../shared/measures.ts";
import { own } from "./keep.ts";
import { decodeRule } from "./screen-rules.ts";

export interface SavedScreen {
  id: string;
  folder: string;
  name: string;
  rules: Rule[];
  /** Rules on what is switched off or not shown now, kept to come back with it. A screen with no others isn't shown. */
  resting?: unknown[];
}

export const key = "stock-desk:screens";

/** Buying and selling pressure, and the group's rating: they only count in the Composite Rating now. */
const GONE = new Set<unknown>(["pressure", "industryRating"]);

function rests(rule: unknown) {
  const measure = (rule as Rule | null)?.measure;
  return GONE.has(measure) || (!PATTERNS && measure === PATTERN_MEASURE);
}

/** Every screen in the storage, also one that has only resting rules. */
export function storedScreens(raw: string | null): SavedScreen[] {
  const screens = JSON.parse(raw ?? "[]");
  if (!Array.isArray(screens) || !screens.every(s => s && typeof s.id === "string" &&
    typeof s.name === "string" && typeof s.folder === "string" && Array.isArray(s.rules) && s.rules.length <= MAX_RULES &&
    s.rules.length + (s.resting?.length ?? 0) > 0)) {
    throw new Error("Couldn't read saved screens");
  }
  return screens.map(({ resting: before = [], ...s }) => {
    const all: unknown[] = [...s.rules, ...before], resting = all.filter(rests);
    return { ...s, rules: all.filter((r) => !rests(r)).slice(0, MAX_RULES).map(decodeRule), ...(resting.length ? { resting } : {}) };
  });
}

export function readScreens(): SavedScreen[] {
  return storedScreens(own.getItem(key)).filter((s) => s.rules.length)
    .sort((a, b) => a.folder.localeCompare(b.folder) || a.name.localeCompare(b.name));
}
