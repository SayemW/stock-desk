// Puts a day's files into the one release that the app reads them from, with the `gh` command. It is never the "latest":
// that word is for what people download, and as a pre-release GitHub doesn't choose it by itself where the app's is taken back. Nothing that is up ever changes but the two manifests, and those come last.
import { createHash } from "node:crypto";
import { copyFileSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DATA_TAG, MANIFESTS, readManifest, type Manifest } from "../src/shared/manifest.ts";
import type { Asset } from "./daily-releases.ts";

export type Gh = (...args: string[]) => string;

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

function tidy(ask: Gh, folder: string, inUse: Manifest) {
  ask("release", "download", DATA_TAG, "--pattern", "manifest-2*.json", "--dir", folder);
  const manifests = new Map(readdirSync(folder).filter(isOwnManifest).map((name) => {
    const manifest = readManifest(JSON.parse(readFileSync(join(folder, name), "utf8")));
    // What it names isn't known, so nothing goes.
    if (!manifest) throw new Error(`${name} can't be read`);
    return [name, manifest];
  }));
  for (const name of outworn((assets(ask) ?? []).map((a) => a.name), manifests, inUse)) ask("release", "delete-asset", DATA_TAG, name, "--yes");
}

/** Puts out what lies in `dir` with its manifest. One that was cut off goes on from there. */
export function putData(dir: string, manifest: Manifest, ask: Gh) {
  const folder = mkdtempSync(join(tmpdir(), "stock-desk-data-")), named = stamped(manifest), old = join(folder, "old");
  try {
    const files = named.files.map(({ name }, i) => {
      copyFileSync(join(dir, manifest.files[i]!.name), join(folder, name));
      return join(folder, name);
    });
    const [own, newest, spare] = [`manifest-${stampOf(manifest)}.json`, ...MANIFESTS].map((name) => {
      writeFileSync(join(folder, name), JSON.stringify(named, null, 2));
      return join(folder, name);
    }) as [string, string, string];
    if (!assets(ask)) {
      ask("release", "create", DATA_TAG, "--target", FIRST_COMMIT, "--prerelease", "--latest=false", "--title", "What Stock Desk reads each day",
        "--notes", "Company figures and ratings. Stock Desk fetches them by itself: there's nothing here to download or install.");
    }
    upload(ask, [...files, own]);
    // Until here nobody sees any of it. Each exchange has a moment without the file, so the second waits for the first.
    upload(ask, [spare], "--clobber");
    upload(ask, [newest], "--clobber");
    console.log(`Published ${own} in the release "${DATA_TAG}".`);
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
