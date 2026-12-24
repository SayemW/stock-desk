// Publishes the files that daily.ts wrote, with the `gh` command, in the one release that stays and as the day's own:
//   node scripts/daily-publish.ts needed    says whether the last session is still to be published
//   node scripts/daily-publish.ts DIR       publishes, all at once
import { execFileSync } from "node:child_process";
import { appendFileSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { lastClosedSession } from "../src/shared/calendar.ts";
import { readManifest, releaseTag, type Manifest } from "../src/shared/manifest.ts";
import { isOut, putData } from "./data-release.ts";
import { replaceable, surplus, unlike, type Asset, type Release } from "./daily-releases.ts";

const gh = (...args: string[]) => execFileSync("gh", args, { encoding: "utf8", stdio: ["ignore", "pipe", "inherit"] });
const releases = () => JSON.parse(gh("release", "list", "--limit", "100", "--json", "tagName,isDraft")) as Release[];
// A draft has no tag yet, and gh fails on cleaning up one that isn't there.
const remove = ({ tagName, isDraft }: Release) => gh("release", "delete", tagName, "--yes", ...(isDraft ? [] : ["--cleanup-tag"]));
const FORCED = process.env.FORCE === "true";

function needed() {
  const day = lastClosedSession(Date.now(), 60), wanted = FORCED || !isOut(day, gh);
  console.log(wanted ? `${day} is to be built.` : `${day} is already published.`);
  if (process.env.GITHUB_OUTPUT) appendFileSync(process.env.GITHUB_OUTPUT, `needed=${wanted}\n`);
}

/** The day's own release, for copies of the app from before there was the lasting one. */
function publishAlone(dir: string, manifest: Manifest) {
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
}

function publish(dir: string) {
  const manifest = readManifest(JSON.parse(readFileSync(join(dir, "manifest.json"), "utf8")));
  if (!manifest) throw new Error("The manifest isn't whole");
  putData(dir, manifest, gh);
  try {
    publishAlone(dir, manifest);
  } catch (error) {
    // The day is out, so the night goes on.
    console.log(`::error::${releaseTag(manifest.day)} isn't out: ${(error as Error).message}`);
  }
}

const what = process.argv[2];
if (!what) throw new Error("Say `needed`, or the folder to publish");
if (what === "needed") needed();
else publish(what);
