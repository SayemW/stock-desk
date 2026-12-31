// Puts a day's files into the one release that the app reads them from, with the `gh` command. It is never the "latest":
// that word is for what people download, and as a pre-release GitHub doesn't choose it by itself where the app's is taken back. Nothing that is up ever changes but the two manifests, and those come last.
import { createHash } from "node:crypto";
import { copyFileSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DATA_TAG, MANIFESTS, readManifest, type Manifest } from "../src/shared/manifest.ts";

export type Gh = (...args: string[]) => string;
export interface Asset { name: string; size: number; digest?: string | null }

/** The repository's first commit: GitHub lists releases by the day of theirs, so this one stays below every version of the app. */
const FIRST_COMMIT = "1c0c6ae191e1857b28e9308288921b501f37d90f";
/** So many builds are kept, so that an app part way through a download can finish it, and a bad day can be taken back. */
const KEEP = 7;

/** A day's and its build's, as a day can be built twice: its files have other names then. */
const stampOf = ({ day, built }: Manifest) => `${day}-${new Date(built).toISOString().replace(/\D/g, "").slice(0, 14)}`;
const OWN = /^(?:companies|ratings|prices|manifest)-\d{4}-\d\d-\d\d-(\d{14})\.(?:sqlite\.gz|json\.gz|json)$/;
const isOwnManifest = (name: string) => name.startsWith("manifest-") && OWN.test(name);

/** The manifest with the names that its files have in the release, like companies-2026-12-23-20261224004818.sqlite.gz. */
export const stamped = (manifest: Manifest): Manifest =>
  ({ ...manifest, files: manifest.files.map((file) => ({ ...file, name: file.name.replace(".", `-${stampOf(manifest)}.`) })) });

/** What can go: files of ours that none of the newest manifests names, nor the one in use. */
export function outworn(names: readonly string[], manifests: ReadonlyMap<string, Manifest>, inUse: Manifest): string[] {
  const newest = [...manifests].sort(([, a], [, b]) => b.built.localeCompare(a.built)).slice(0, KEEP);
  const kept = new Set([...newest.flatMap(([name, { files }]) => [name, ...files.map((f) => f.name)]), ...inUse.files.map((f) => f.name)]);
  return names.filter((name) => OWN.test(name) && !kept.has(name));
}

function assets(ask: Gh): Asset[] | null {
  const releases = JSON.parse(ask("release", "list", "--limit", "1000", "--json", "tagName")) as { tagName: string }[];
  if (!releases.some((r) => r.tagName === DATA_TAG)) return null;
  return (JSON.parse(ask("release", "view", DATA_TAG, "--json", "assets")) as { assets: Asset[] }).assets;
}

const checksum = (path: string) => `sha256:${createHash("sha256").update(readFileSync(path)).digest("hex")}`;

/** Of these files, the ones that aren't up as they are here. */
function unlike(paths: readonly string[], there: readonly Asset[]): string[] {
  const known = new Map(there.map((a) => [a.name, a]));
  return paths.filter((path) => {
    const asset = known.get(path.split(/[\\/]/).at(-1)!);
    return asset?.size !== statSync(path).size || (!!asset.digest && asset.digest !== checksum(path));
  });
}

/** Uploads what isn't there yet, and looks whether it arrived. */
function upload(ask: Gh, paths: readonly string[], ...flags: string[]) {
  const lacking = unlike(paths, assets(ask) ?? []);
  if (lacking.length) ask("release", "upload", DATA_TAG, ...lacking, ...flags);
  const wrong = unlike(lacking, assets(ask) ?? []);
  if (wrong.length) throw new Error(`Didn't arrive whole: ${wrong.map((path) => path.split(/[\\/]/).at(-1)).join(", ")}`);
}

/** The manifests of the builds that are kept, by name. */
function kept(ask: Gh, folder: string): Map<string, Manifest> {
  ask("release", "download", DATA_TAG, "--pattern", "manifest-2*.json", "--dir", folder);
  return new Map(readdirSync(folder).filter(isOwnManifest).map((name) => {
    const manifest = readManifest(JSON.parse(readFileSync(join(folder, name), "utf8")));
    // What it names isn't known, so nothing may go.
    if (!manifest) throw new Error(`${name} can't be read`);
    return [name, manifest];
  }));
}

function tidy(ask: Gh, folder: string, inUse: Manifest) {
  const manifests = kept(ask, folder);
  for (const name of outworn((assets(ask) ?? []).map((a) => a.name), manifests, inUse)) ask("release", "delete-asset", DATA_TAG, name, "--yes");
}

/** The two manifests that readers ask for, in their order; fewer where one is missing. */
function inUse(ask: Gh): (Manifest | null)[] {
  const names = new Set(assets(ask)?.map((a) => a.name));
  return MANIFESTS.filter((one) => names.has(one)).map((name) => readManifest(JSON.parse(ask("release", "download", DATA_TAG, "--pattern", name, "--output", "-"))));
}

/** The manifest in use; null without one. */
export const dataNow = (ask: Gh): Manifest | null => inUse(ask)[0] ?? null;

/** Takes away what an upload that was cut off left half there of these files: GitHub refuses the name a second time. Never one that somebody may be reading. */
function clearHalf(ask: Gh, paths: readonly string[]) {
  const there = assets(ask) ?? [], names = new Set(there.map((a) => a.name));
  const half = unlike(paths, there).map((path) => path.split(/[\\/]/).at(-1)!).filter((name) => names.has(name));
  if (!half.length) return;
  const read = new Set(inUse(ask).flatMap((m) => m?.files.map((f) => f.name) ?? []));
  for (const name of half) {
    if (read.has(name)) throw new Error(`${name} is in use and isn't what it should be`);
    ask("release", "delete-asset", DATA_TAG, name, "--yes");
  }
}

/**
 * Whether a day was put out, also where it was taken back since: it isn't made again by itself then. One that was cut off before
 * its manifest came into use isn't out: what is in use is older than it, and after taking back it's newer.
 */
export function isOut(day: string, ask: Gh): boolean {
  const now = dataNow(ask), from = now && stampOf(now).slice(now.day.length + 1);
  return !!from && (assets(ask) ?? []).some(({ name }) => name.startsWith(`manifest-${day}-`) && isOwnManifest(name) && OWN.exec(name)![1]! <= from);
}

/** The companies of the newest day, as `companies.sqlite.gz` in `dir`. */
export function fetchCompanies(dir: string, ask: Gh) {
  const file = dataNow(ask)?.files.find((f) => f.kind === "companies");
  if (!file) throw new Error("No day is out");
  mkdirSync(dir, { recursive: true });
  const path = join(dir, "companies.sqlite.gz");
  ask("release", "download", DATA_TAG, "--pattern", file.name, "--output", path);
  if (checksum(path) !== `sha256:${file.sha256}`) throw new Error(`${file.name} didn't arrive whole`);
}

/** Puts one manifest in the place of both, one after the other. Each exchange has a moment without the file, so the second waits for the first. */
function exchange(ask: Gh, folder: string, manifest: Manifest) {
  const [newest, spare] = MANIFESTS.map((name) => join(folder, name)) as [string, string];
  for (const path of [spare, newest]) {
    writeFileSync(path, JSON.stringify(manifest, null, 2));
    upload(ask, [path], "--clobber");
  }
}

/** When its files were built, by their names: a manifest that was put back is newer than they are. */
const filesFrom = ({ files }: Manifest) => OWN.exec(files[0]!.name)?.[1] ?? "";

/**
 * Takes the newest day back: the build before it is in use again, or the last one of `day`. It counts as built now, or whoever
 * has the bad one would keep it.
 */
export function putDataBack(day: string | null, ask: Gh, now = new Date()): Manifest {
  const folder = mkdtempSync(join(tmpdir(), "stock-desk-data-")), bad = dataNow(ask);
  try {
    if (!bad) throw new Error("No day is out");
    const before = [...kept(ask, join(folder, "old")).values()].filter((m) => filesFrom(m) < filesFrom(bad) && (!day || m.day === day));
    const good = before.sort((a, b) => filesFrom(b).localeCompare(filesFrom(a)))[0];
    if (!good) throw new Error(day ? `No build of ${day} from before the one in use is kept` : "There is no build before the one in use");
    const there = new Set(assets(ask)?.map((a) => a.name)), lost = good.files.filter((f) => !there.has(f.name));
    if (lost.length) throw new Error(`Not there any more: ${lost.map((f) => f.name).join(", ")}`);
    const back = { ...good, built: now.toISOString() }, own = join(folder, `manifest-${stampOf(back)}.json`);
    writeFileSync(own, JSON.stringify(back, null, 2));
    upload(ask, [own]);
    exchange(ask, folder, back);
    return back;
  } finally {
    rmSync(folder, { recursive: true, force: true });
  }
}

/** Puts out what lies in `dir` with its manifest. One that was cut off goes on from there. */
export function putData(dir: string, manifest: Manifest, ask: Gh) {
  const folder = mkdtempSync(join(tmpdir(), "stock-desk-data-")), named = stamped(manifest), old = join(folder, "old");
  try {
    const files = named.files.map(({ name }, i) => {
      copyFileSync(join(dir, manifest.files[i]!.name), join(folder, name));
      return join(folder, name);
    });
    const own = join(folder, `manifest-${stampOf(manifest)}.json`);
    writeFileSync(own, JSON.stringify(named, null, 2));
    if (!assets(ask)) {
      ask("release", "create", DATA_TAG, "--target", FIRST_COMMIT, "--prerelease", "--latest=false", "--title", "What Stock Desk reads each day",
        "--notes", "Company figures and ratings. Stock Desk fetches them by itself: there's nothing here to download or install.");
    }
    clearHalf(ask, [...files, own]);
    upload(ask, [...files, own]);
    // Until here nobody sees any of it.
    exchange(ask, folder, named);
    console.log(`Published ${manifest.day} in the release "${DATA_TAG}".`);
    try {
      tidy(ask, old, named);
    } catch (error) {
      // The day is out, so whatever waits for it goes on.
      console.log(`::warning::Old data wasn't tidied up: ${(error as Error).message}`);
    }
  } finally {
    rmSync(folder, { recursive: true, force: true });
  }
}
