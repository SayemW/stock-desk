// What to do with the releases there are. Only those tagged as a day's data are ever touched.
import type { PublishedFile } from "../src/shared/manifest.ts";

export interface Release { tagName: string; isDraft: boolean }
export interface Asset { name: string; size: number; digest?: string | null }

/** Days kept, so that an app part way through a download can finish it. */
const KEEP = 7;

/** Whether a release under `tag` has to go first: a draft left by a failed run, or any if forced. */
export function replaceable(releases: Release[], tag: string, forced: boolean): boolean {
  const there = releases.find((r) => r.tagName === tag);
  if (there && !there.isDraft && !forced) throw new Error(`${tag} is already published`);
  return there !== undefined;
}

/** The files that aren't among the assets with the same size and checksum. */
export function unlike(files: PublishedFile[], assets: Asset[]): string[] {
  const there = new Map(assets.map((a) => [a.name, a]));
  const same = (f: PublishedFile, a: Asset | undefined) => a?.size === f.size && (!a.digest || a.digest === `sha256:${f.sha256}`);
  const wrong = files.filter((f) => !same(f, there.get(f.name))).map((f) => f.name);
  return there.has("manifest.json") ? wrong : [...wrong, "manifest.json"];
}

/** The tags of days older than the newest few. */
export function surplus(releases: Release[]): string[] {
  const days = releases.map((r) => r.tagName).filter((tag) => /^data-\d{4}-\d\d-\d\d$/.test(tag));
  return days.sort().reverse().slice(KEEP);
}
