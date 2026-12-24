// Puts a signed version out, with the `gh` command, or takes one back:
//   node scripts/app-publish.ts out PACKAGES TEXTS SIGNED VERSION COMMIT
//   node scripts/app-publish.ts back BAD GOOD SIGNED
// `out` makes the release with the packages first and changes what the apps read last, so that an app never hears of a
// package that isn't there. `back` gives the apps the description of GOOD again and hides the packages of BAD: nobody
// else gets it. Who has it already keeps it until a newer version comes, as an app never goes to a lower number.
// Neither is ever the "latest" release: that one is the day's data, and the apps and the site read it there.
import { execFileSync } from "node:child_process";
import { mkdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { checksum, orderOf } from "../desktop/description.ts";
import { appsFor, checkSigned, newsOf, readTexts, signedOf, sourceNow, systems, tagOf, zipOf } from "./app-release.ts";
import { about } from "./app-show.ts";

export type Gh = (...args: string[]) => string;
interface Asset { name: string; size: number; digest?: string | null }
interface Release { tagName: string; isDraft: boolean }

const gh: Gh = (...args) => execFileSync("gh", args, { encoding: "utf8", stdio: ["ignore", "pipe", "inherit"] });
const list = (ask: Gh) => JSON.parse(ask("release", "list", "--limit", "1000", "--json", "tagName,isDraft")) as Release[];
const assets = (ask: Gh, tag: string) => (JSON.parse(ask("release", "view", tag, "--json", "assets")) as { assets: Asset[] }).assets;

/** The files that didn't arrive as they are here. */
function amiss(files: string[], there: Asset[]): string[] {
  const known = new Map(there.map((asset) => [asset.name, asset]));
  return files.filter((file) => {
    const asset = known.get(file.split(/[\\/]/).at(-1)!);
    return asset?.size !== statSync(file).size || !!asset.digest && asset.digest !== `sha256:${checksum(readFileSync(file))}`;
  });
}

function pointTo(ask: Gh, signed: string, apps: string) {
  const files = systems.map((system) => join(signed, signedOf(system)));
  if (!list(ask).some((release) => release.tagName === apps)) {
    ask("release", "create", apps, "--title", "What the apps read", "--notes", "The Mac and Windows apps look here for their newest version. To install one, take it from its own release.", "--prerelease", "--latest=false");
  }
  ask("release", "upload", apps, ...files, "--clobber");
  const wrong = amiss(files, assets(ask, apps));
  if (wrong.length) throw new Error(`The apps may read something else now: ${wrong.join(", ")}`);
}

export interface Out { packages: string; signed: string; version: string; news: string; commit: string }
export function putOut({ packages, signed, version, news, commit }: Out, ask: Gh = gh, source = sourceNow()) {
  checkSigned(signed, version, source, packages);
  const tag = tagOf(version), there = list(ask).filter((release) => /^app-v/.test(release.tagName));
  if (there.some((release) => release.tagName === tag)) throw new Error(`There is a release ${tag} already`);
  const newer = there.find((release) => !release.isDraft && orderOf(release.tagName.slice("app-v".length), 1) > orderOf(version, 1));
  if (newer) throw new Error(`${newer.tagName} is newer`);
  const files = systems.flatMap((system) => [join(packages, zipOf(system)), join(signed, signedOf(system))]);
  ask("release", "create", tag, ...files, "--draft", "--prerelease", "--latest=false", "--target", commit, "--title", `Stock Desk ${version} for Mac and Windows`, "--notes", news);
  const wrong = amiss(files, assets(ask, tag));
  if (wrong.length) throw new Error(`Nothing is out: ${wrong.join(", ")} didn't arrive whole`);
  ask("release", "edit", tag, "--draft=false", "--prerelease", "--latest=false");
  pointTo(ask, signed, appsFor(source));
}

export function putBack(bad: string, good: string, folder: string, ask: Gh = gh, source = sourceNow()) {
  if (orderOf(good, 1) >= orderOf(bad, 1)) throw new Error("The good version is the older one");
  mkdirSync(folder, { recursive: true });
  ask("release", "download", tagOf(good), "--dir", folder, ...systems.flatMap((system) => ["--pattern", signedOf(system)]));
  checkSigned(folder, good, source);
  pointTo(ask, folder, appsFor(source));
  ask("release", "edit", tagOf(bad), "--draft");
}

if (import.meta.main) {
  const [what, ...rest] = process.argv.slice(2);
  if (what === "out") {
    const [packages, texts, signed, version, commit] = rest;
    const news = about(newsOf(version, readFileSync("desktop/news.md", "utf8")), readTexts(texts), commit);
    putOut({ packages, signed, version, news, commit });
  } else if (what === "back") putBack(rest[0], rest[1], rest[2]);
  else throw new Error("Say out or back");
  console.log("Done.");
}
