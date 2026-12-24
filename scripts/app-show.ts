// Says what a version is, before anything is signed:
//   SUMS='{"darwin-arm64":"...",...}' READ=COMMIT node scripts/app-show.ts PACKAGES TEXTS
// PACKAGES holds the zips, and SUMS their checksums as each was made. The texts to be signed are written to TEXTS. No
// key, and nothing is changed anywhere. It fails, and so nothing is released, where something of what signs, builds or
// takes a version has changed since the last one, unless READ names this very commit: a second one has read it then.
import { execFileSync } from "node:child_process";
import { appendFileSync, mkdirSync, readFileSync } from "node:fs";
import { contentOf, orderOf } from "../desktop/description.ts";
import { newsOf, seal, sourceNow, systems, SYSTEMS, tagOf, versionNow, writeTexts } from "./app-release.ts";

/** What signs, builds, puts out and takes a version, as git takes paths. Whole folders, so that a new file is in it by itself. */
export const GUARDED = ["desktop", "packaging", ".github/workflows", "scripts/app-*", "scripts/build.ts", "scripts/page.ts", "test/app-release.test.ts",
  "package.json", "package-lock.json", "tsconfig.json", ".npmrc", ":(exclude)desktop/news.md"];
const ABOUT = "desktop/package.json";

/** What's new and what the packages are, for the page of the run and of the release. */
export function about(news: string, texts: string[], commit: string): string {
  const rows = texts.map((text, i) => {
    const { size, sha256 } = contentOf(text);
    return `| ${SYSTEMS[systems[i]]} | ${(size / 1e6).toFixed(0)} MB | \`${sha256}\` |`;
  });
  return ["## What's new", "", news, "", "## The packages", "", "| For | Size | SHA-256 |", "|---|---|---|", ...rows, "",
    `Made from commit \`${commit}\` of main. Each was opened on a computer of its own kind, and took a trial update there.`, ""].join("\n");
}

export interface Guard { before: string | null; changed: string[]; commit: string; read: string }
/** What has to be read by a second one before this goes out; null if nothing is left to read. */
export function unread({ before, changed, commit, read }: Guard): string | null {
  if (read === commit || before && !changed.length) return null;
  const what = before ? `Changed since ${before}: ${changed.join(", ")}` : "This is the first version, so all of what signs and builds it is new";
  return `${what}. Once a second one has read that, start again with \`read\` as ${commit}`;
}

export function checkSums(texts: string[], sums: Record<string, string>) {
  const other = systems.filter((system, i) => contentOf(texts[i]).sha256 !== sums[system]);
  if (other.length) throw new Error(`Not the packages that were made: ${other.join(", ")}`);
}

const git = (...args: string[]) => execFileSync("git", args, { encoding: "utf8" }).trim();
const lines = (text: string) => text.split("\n").filter(Boolean);

/** What of it has changed since `before`; the number in the app's package.json is no change. */
function changedSince(before: string): string[] {
  const without = (commit: string) => JSON.stringify({ ...JSON.parse(git("show", `${commit}:${ABOUT}`)) as object, version: null });
  return lines(git("diff", "--name-only", before, "HEAD", "--", ...GUARDED)).filter((file) => file !== ABOUT || without(before) !== without("HEAD"));
}

if (import.meta.main) {
  const [packages, folder] = process.argv.slice(2), { SUMS = "{}", READ = "", GITHUB_STEP_SUMMARY, GITHUB_OUTPUT } = process.env;
  const version = versionNow(), source = sourceNow(), commit = git("rev-parse", "HEAD"), before = lines(git("tag", "--list", "app-v*", "--sort=-version:refname"))[0] ?? null;
  if (before && orderOf(version, 1) <= orderOf(before.slice(tagOf("").length), 1)) throw new Error(`${before} is out already: the next one needs a higher number in desktop/package.json`);
  mkdirSync(folder, { recursive: true });
  const texts = writeTexts(version, source?.generation ?? 1, packages, folder);
  checkSums(texts, JSON.parse(SUMS) as Record<string, string>);
  const changed = before ? changedSince(before) : [], left = unread({ before, changed, commit, read: READ.trim() });
  const state = source ? left ?? "It goes out now." : "It can't be released yet: the apps have no key.";
  const page = `# Stock Desk ${version}\n\n**${state}**\n\n${about(newsOf(version, readFileSync("desktop/news.md", "utf8")), texts, commit)}`;
  console.log(page);
  if (GITHUB_STEP_SUMMARY) appendFileSync(GITHUB_STEP_SUMMARY, page);
  if (GITHUB_OUTPUT) appendFileSync(GITHUB_OUTPUT, `version=${version}\nshown=${seal(texts)}\nready=${source !== null}\n`);
  if (source && left) process.exitCode = 1;
}
