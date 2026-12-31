// Publishes the files that daily.ts wrote as the day's release, with the `gh` command:
//   node scripts/daily-publish.ts needed    says whether the last session is still to be published
//   node scripts/daily-publish.ts DIR       publishes, all at once
//   node scripts/daily-publish.ts fill DIR  puts the newest day that is out into the lasting release too, by way of DIR
import { execFileSync } from "node:child_process";
import { appendFileSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { lastClosedSession } from "../src/shared/calendar.ts";
import { readManifest, releaseTag } from "../src/shared/manifest.ts";
import { putData } from "./data-release.ts";
import { newestDay, replaceable, surplus, unlike, type Asset, type Release } from "./daily-releases.ts";

const gh = (...args: string[]) => execFileSync("gh", args, { encoding: "utf8", stdio: ["ignore", "pipe", "inherit"] });
const releases = () => JSON.parse(gh("release", "list", "--limit", "100", "--json", "tagName,isDraft")) as Release[];
// A draft has no tag yet, and gh fails on cleaning up one that isn't there.
const remove = ({ tagName, isDraft }: Release) => gh("release", "delete", tagName, "--yes", ...(isDraft ? [] : ["--cleanup-tag"]));
const FORCED = process.env.FORCE === "true";

function needed() {
  const tag = releaseTag(lastClosedSession(Date.now(), 60));
  const wanted = FORCED || !releases().some((r) => r.tagName === tag && !r.isDraft);
  console.log(wanted ? `${tag} is to be built.` : `${tag} is already published.`);
  if (process.env.GITHUB_OUTPUT) appendFileSync(process.env.GITHUB_OUTPUT, `needed=${wanted}\n`);
}

function publish(dir: string) {
  const manifest = readManifest(JSON.parse(readFileSync(join(dir, "manifest.json"), "utf8")));
  if (!manifest) throw new Error("The manifest isn't whole");
  const tag = releaseTag(manifest.day);
  const there = replaceable(releases(), tag, FORCED);
  if (there) remove(there);
  const notes = `Data for ${manifest.day}, built ${manifest.built}. The app fetches it by itself.`;
  const paths = [...manifest.files.map((f) => f.name), "manifest.json"].map((name) => join(dir, name));
  gh("release", "create", tag, ...paths, "--draft", "--title", `Data for ${manifest.day}`, "--notes", notes);
  const { assets } = JSON.parse(gh("release", "view", tag, "--json", "assets")) as { assets: Asset[] };
  const wrong = unlike(manifest.files, assets);
  if (wrong.length) throw new Error(`Didn't arrive whole: ${wrong.join(", ")}`);
  // Until here nobody sees any of it, and from here on all of it.
  gh("release", "edit", tag, "--draft=false", "--latest");
  console.log(`Published ${tag}.`);
  for (const old of surplus(releases())) remove(old);
  // Beside it into the one release that will take its place. Nobody reads that yet, so the night doesn't wait for it.
  try {
    putData(dir, manifest, gh);
  } catch (error) {
    console.log(`::error::The release "data" doesn't have ${manifest.day}: ${(error as Error).message}`);
  }
}

/** The very files that are out, so that both places have the same. */
function fill(dir: string) {
  const day = newestDay(releases());
  if (!day) throw new Error("No day is out");
  gh("release", "download", releaseTag(day), "--dir", dir);
  const manifest = readManifest(JSON.parse(readFileSync(join(dir, "manifest.json"), "utf8")));
  if (manifest?.day !== day) throw new Error("The manifest isn't whole, or of another day");
  putData(dir, manifest, gh);
}

const [what, into] = process.argv.slice(2);
if (!what) throw new Error("Say `needed`, or the folder to publish");
if (what === "needed") needed();
else if (what === "fill") fill(into ?? "out");
else publish(what);
