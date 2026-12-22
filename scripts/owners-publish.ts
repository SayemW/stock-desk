// Keeps the funds' counts in a release of their own, with the `gh` command:
//   node scripts/owners-publish.ts fetch DIR      gets the positions of the quarters counted before
//   node scripts/owners-publish.ts publish DIR    publishes what owners.ts wrote, if it's anything new
import { execFileSync } from "node:child_process";
import { mkdirSync, readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { missing, outdated } from "./owner-releases.ts";
import type { Asset } from "./daily-releases.ts";
import { isPacked, type Packed } from "../src/shared/manifest.ts";
import { OWNERS_TAG } from "../src/shared/owners.ts";

const gh = (...args: string[]) => execFileSync("gh", args, { encoding: "utf8", stdio: ["ignore", "pipe", "inherit"] });
/** Null without the release. Any other failure ends the run: nothing is to be started over by mistake. */
function assets(): Asset[] | null {
  const releases = JSON.parse(gh("release", "list", "--limit", "100", "--json", "tagName")) as { tagName: string }[];
  if (!releases.some((r) => r.tagName === OWNERS_TAG)) return null;
  return (JSON.parse(gh("release", "view", OWNERS_TAG, "--json", "assets")) as { assets: Asset[] }).assets;
}

function readPacked(text: string): Packed {
  const file: unknown = JSON.parse(text);
  if (!isPacked(file)) throw new Error("The manifest isn't whole");
  return file;
}

function fetchPositions(dir: string) {
  mkdirSync(dir, { recursive: true });
  const there = assets()?.filter((a) => a.name.endsWith(".parquet")) ?? [];
  if (there.length) gh("release", "download", OWNERS_TAG, "--pattern", "*.parquet", "--dir", dir);
  console.log(`${there.length} quarters were counted before.`);
}

function publish(dir: string) {
  const file = readPacked(readFileSync(join(dir, "manifest.json"), "utf8"));
  const there = assets();
  const before = there?.some((a) => a.name === "manifest.json")
    ? readPacked(gh("release", "download", OWNERS_TAG, "--pattern", "manifest.json", "--output", "-")) : null;
  if (before?.rawSha256 === file.rawSha256) return console.log("Nothing new.");
  // Never the latest: that's the daily data, which the app asks for by that word.
  if (!there) gh("release", "create", OWNERS_TAG, "--latest=false", "--title", "Funds holding each stock", "--notes", "Counted from SEC's files of Form N-PORT. The app fetches it by itself.");
  const names = [...readdirSync(dir).filter((n) => n.endsWith(".parquet") && !there?.some((a) => a.name === n)), file.name];
  gh("release", "upload", OWNERS_TAG, ...names.map((n) => join(dir, n)));
  const lost = missing(names, file, assets() ?? []);
  if (lost.length) throw new Error(`Didn't arrive whole: ${lost.join(", ")}`);
  // Until here nobody sees any of it.
  gh("release", "upload", OWNERS_TAG, join(dir, "manifest.json"), "--clobber");
  for (const old of outdated(assets() ?? [], [file.name, before?.name])) gh("release", "delete-asset", OWNERS_TAG, old, "--yes");
  console.log(`Published ${file.name}.`);
}

const [what, dir] = process.argv.slice(2);
if (!dir || (what !== "fetch" && what !== "publish")) throw new Error("Say `fetch` or `publish`, and the folder");
if (what === "fetch") fetchPositions(dir);
else publish(dir);
