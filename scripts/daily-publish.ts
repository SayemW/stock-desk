// Publishes the files that daily.ts wrote, with the `gh` command, in the one release that stays:
//   node scripts/daily-publish.ts needed    says whether the last session is still to be published
//   node scripts/daily-publish.ts DIR       publishes, all at once
import { execFileSync } from "node:child_process";
import { appendFileSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { lastClosedSession } from "../src/shared/calendar.ts";
import { readManifest } from "../src/shared/manifest.ts";
import { isOut, putData } from "./data-release.ts";

const gh = (...args: string[]) => execFileSync("gh", args, { encoding: "utf8", stdio: ["ignore", "pipe", "inherit"] });
const FORCED = process.env.FORCE === "true";

function needed() {
  const day = lastClosedSession(Date.now(), 60), wanted = FORCED || !isOut(day, gh);
  console.log(wanted ? `${day} is to be built.` : `${day} is already published.`);
  if (process.env.GITHUB_OUTPUT) appendFileSync(process.env.GITHUB_OUTPUT, `needed=${wanted}\n`);
}

function publish(dir: string) {
  const manifest = readManifest(JSON.parse(readFileSync(join(dir, "manifest.json"), "utf8")));
  if (!manifest) throw new Error("The manifest isn't whole");
  putData(dir, manifest, gh);
}

const what = process.argv[2];
if (!what) throw new Error("Say `needed`, or the folder to publish");
if (what === "needed") needed();
else publish(what);
