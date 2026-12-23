// What to do with the releases there are. Only those tagged as a day's data are ever touched.
import type { PublishedFile } from "../src/shared/manifest.ts";

export interface Release { tagName: string; isDraft: boolean }
export interface Asset { name: string; size: number; digest?: string | null }

/** Days kept, so that an app part way through a download can finish it. */
const KEEP = 7;

/** The release under `tag` that has to go first: a draft left by a failed run, or any if forced. */
export function replaceable(releases: Release[], tag: string, forced: boolean): Release | undefined {
  const there = releases.find((r) => r.tagName === tag);
  if (there && !there.isDraft && !forced) throw new Error(`${tag} is already published`);
  return there;
}

/** The files that aren't among the assets with the same size and checksum. */
export function unlike(files: PublishedFile[], assets: Asset[]): string[] {
  const there = new Map(assets.map((a) => [a.name, a]));
  const same = (f: PublishedFile, a: Asset | undefined) => a?.size === f.size && (!a.digest || a.digest === `sha256:${f.sha256}`);
  const wrong = files.filter((f) => !same(f, there.get(f.name))).map((f) => f.name);
  return there.has("manifest.json") ? wrong : [...wrong, "manifest.json"];
}

const ofDays = (releases: Release[]) => releases.filter((r) => /^data-\d{4}-\d\d-\d\d$/.test(r.tagName));

/** The newest day that is out; null if there is none. */
export const newestDay = (releases: Release[]): string | null =>
  ofDays(releases).filter((r) => !r.isDraft).map((r) => r.tagName.slice("data-".length)).sort().at(-1) ?? null;

/** The days older than the newest few. */
export function surplus(releases: Release[]): Release[] {
  return ofDays(releases).sort((a, b) => b.tagName.localeCompare(a.tagName)).slice(KEEP);
}
