// Puts a signed version out, with the `gh` command, or takes one back:
//   SUMS='{"mac":"...",...}' node scripts/app-publish.ts out PACKAGES TEXTS SIGNED VERSION COMMIT
//   node scripts/app-publish.ts back BAD [GOOD]
// `out` makes the release with the packages first and changes what the apps read last, so that an app never hears of a
// package that isn't there. `back` hides BAD from the apps: it gives them the description of GOOD again, or without GOOD
// none, which they read as "no newer one". Then it hides the packages: nobody else gets it. Who has it already keeps it until a newer version comes, as an app never goes to a lower number.
// As long as the day's data is read from the "latest" release, no version of the app may be it.
import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync, statSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { checksum, orderOf } from "../desktop/description.ts";
import { appsFor, checkSigned, checkSums, downloads, newsOf, readTexts, signedOf, sourceNow, systems, tagOf, zipOf } from "./app-release.ts";
import { about } from "./app-show.ts";

export type Gh = (...args: string[]) => string;
interface Asset { name: string; size: number; digest?: string | null }
interface Release { tagName: string; isDraft: boolean; name: string }

const gh: Gh = (...args) => execFileSync("gh", args, { encoding: "utf8", stdio: ["ignore", "pipe", "inherit"] });
const list = (ask: Gh) => JSON.parse(ask("release", "list", "--limit", "1000", "--json", "tagName,isDraft,name")) as Release[];
const assets = (ask: Gh, tag: string) => (JSON.parse(ask("release", "view", tag, "--json", "assets")) as { assets: Asset[] }).assets;

const versions = (ask: Gh) => list(ask).filter(({ tagName }) => tagName.startsWith(tagOf("")));
const newerThan = (version: string, there: Release[]) => there.find(({ tagName, isDraft }) => !isDraft && orderOf(tagName.slice(tagOf("").length), 1) > orderOf(version, 1));

/** Once the data has its own place, the newest version is the latest release, so that its downloads are found there. */
const IS_LATEST: boolean = false;
const SHOWN = IS_LATEST ? ["--latest"] : ["--prerelease", "--latest=false"];

/** In the name of one that was taken back, so that no second try puts it out again. */
const TAKEN_BACK = "(taken back)";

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

export interface Out { packages: string; signed: string; version: string; news: string; commit: string; sums: Record<string, string> }
export function putOut({ packages, signed, version, news, commit, sums }: Out, ask: Gh = gh, source = sourceNow()) {
  checkSigned(signed, version, source, packages);
  checkSums(packages, sums);
  const tag = tagOf(version), there = versions(ask);
  const begun = there.find((release) => release.tagName === tag);
  if (begun?.name.includes(TAKEN_BACK)) throw new Error(`${tag} was taken back. A mended one needs a higher number`);
  const newer = newerThan(version, there);
  if (newer) throw new Error(`${newer.tagName} is newer`);
  const files = [...downloads.map((name) => join(packages, name)), ...systems.flatMap((system) => [join(packages, zipOf(system)), join(signed, signedOf(system))])];
  // One that was cut off goes on from there, as long as what's there is the very same.
  if (!begun) ask("release", "create", tag, ...files, "--draft", ...(IS_LATEST ? [] : ["--prerelease"]), "--latest=false", "--target", commit, "--title", `Stock Desk ${version} for Mac and Windows`, "--notes", news);
  const wrong = amiss(files, assets(ask, tag));
  const hint = begun?.isDraft ? ". It's a draft that nobody has seen, so it may be deleted: then run this again" : "";
  if (wrong.length) throw new Error(begun ? `There is another ${tag} already: ${wrong.join(", ")}${hint}` : `Nothing is out: ${wrong.join(", ")} didn't arrive whole`);
  if (!begun || begun.isDraft) ask("release", "edit", tag, "--draft=false", ...SHOWN);
  pointTo(ask, signed, appsFor(source));
}

/** Works for the first version too, and for the first after a rescue: neither has an older one that the apps would believe. */
export function putBack(bad: string, good?: string, ask: Gh = gh, source = sourceNow()) {
  const apps = appsFor(source);
  const there = versions(ask);
  if (!there.some((release) => release.tagName === tagOf(bad))) throw new Error(`There is no ${tagOf(bad)}`);
  const newer = newerThan(bad, there);
  if (newer) throw new Error(`The apps read of ${newer.tagName} already, not of ${bad}`);
  if (good) {
    if (orderOf(good, 1) >= orderOf(bad, 1)) throw new Error("The good version is the older one");
    const folder = mkdtempSync(join(tmpdir(), "stock-desk-back-"));
    ask("release", "download", tagOf(good), "--dir", folder, ...systems.flatMap((system) => ["--pattern", signedOf(system)]));
    checkSigned(folder, good, source);
    pointTo(ask, folder, apps);
    if (IS_LATEST) ask("release", "edit", tagOf(good), "--latest");
  } else {
    const ours = systems.map(signedOf);
    for (const { name } of assets(ask, apps)) if (ours.includes(name)) ask("release", "delete-asset", apps, name, "--yes");
    if (assets(ask, apps).some(({ name }) => ours.includes(name))) throw new Error("The apps can still read it");
  }
  ask("release", "edit", tagOf(bad), "--draft", "--title", `Stock Desk ${bad} ${TAKEN_BACK}`);
}

if (import.meta.main) {
  const [what, ...rest] = process.argv.slice(2);
  if (what === "out") {
    const [packages, texts, signed, version, commit] = rest;
    const news = about(newsOf(version, readFileSync("desktop/news.md", "utf8")), readTexts(texts), commit);
    putOut({ packages, signed, version, news, commit, sums: JSON.parse(process.env.SUMS ?? "{}") as Record<string, string> });
  } else if (what === "back") putBack(rest[0], rest[1]);
  else throw new Error("Say out or back");
  console.log("Done.");
}
