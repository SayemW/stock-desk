// What's in the release with the funds' counts, and what of it can go. Only files of its own kinds are ever touched.
import type { Asset } from "./daily-releases.ts";
import { QUARTERS } from "../src/shared/owners.ts";
import type { Packed } from "../src/shared/manifest.ts";

/** The names that aren't there; for the app's file also if it's another than the one written. */
export function missing(names: readonly string[], file: Packed, assets: readonly Asset[]): string[] {
  const there = new Map(assets.map((a) => [a.name, a]));
  const whole = (a: Asset) => a.name !== file.name || (a.size === file.size && (!a.digest || a.digest === `sha256:${file.sha256}`));
  return names.filter((name) => !there.has(name) || !whole(there.get(name)!));
}

/** The quarters whose positions are among these files, newest first. */
export const counted = (names: readonly string[]) => names.flatMap((name) => /^positions-(\d{4}-\d\d-\d\d)\.parquet$/.exec(name)?.[1] ?? []).sort().reverse();

/** Files for the app but the ones in use, which somebody may be downloading, and quarters beyond those shown. */
export function outdated(assets: readonly Asset[], inUse: readonly (string | undefined)[]): string[] {
  const names = assets.map((a) => a.name);
  const quarters = names.filter((n) => /^positions-\d{4}-\d\d-\d\d\.parquet$/.test(n)).sort().reverse();
  return [...names.filter((n) => /^owners-[\d-]+\.json\.gz$/.test(n) && !inUse.includes(n)), ...quarters.slice(QUARTERS)];
}
