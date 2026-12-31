// The saved screens, as they are kept.
import { PATTERN_MEASURE, PATTERNS } from "../shared/patterns.ts";
import type { Rule } from "../shared/measure-types.ts";
import { goneLine, isGone } from "../shared/gone.ts";
import { IN, MAX_RULES } from "../shared/measures.ts";
import { own } from "./keep.ts";
import { decodeRule } from "./screen-rules.ts";

export interface SavedScreen {
  id: string;
  folder: string;
  name: string;
  rules: Rule[];
  /** Rules on what is switched off or not shown now, kept to come back with it. A screen with no others is shown only to say what is gone. */
  resting?: unknown[];
}

export const key = "stock-desk:screens";

const measureOf = (rule: unknown) => (rule as Rule | null)?.measure;

function rests(rule: unknown) {
  const measure = measureOf(rule);
  return isGone(measure) || (!PATTERNS && measure === PATTERN_MEASURE);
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
  return storedScreens(own.getItem(key)).filter((s) => s.rules.length || goneFrom(s, []))
    .sort((a, b) => a.folder.localeCompare(b.folder) || a.name.localeCompare(b.name));
}

/** What a screen goes without, itself or through another screen that its rules name: it may find more stocks than it did. */
export function goneFrom(screen: Pick<SavedScreen, "id" | "rules" | "resting">, all: readonly SavedScreen[]): string {
  const seen = new Set([screen]);
  for (const { rules } of seen) {
    for (const { measure, of } of rules) {
      const named = measure === IN && all.find(({ id }) => of === `screen:${id}`);
      if (named) seen.add(named);
    }
  }
  return goneLine([...seen].flatMap(({ resting = [] }) => resting.map(measureOf)),
    screen.rules.length ? "found without that rule" : "this screen has no other rule. Add one, or delete it");
}

/** What stays put by when a screen is kept: saved by its owner, who was told what is gone, it's without that. */
export const restingOf = (before: SavedScreen | undefined, saved: boolean) =>
  (before?.resting ?? []).filter((rule) => !saved || !isGone(measureOf(rule)));
