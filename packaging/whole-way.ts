// The release's own scripts at the real GitHub, with keys made here and drafts alone; all of it is removed at the end.
//   GH_TOKEN=... GH_REPO=... node packaging/whole-way.ts PACKAGES
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { generateKeyPairSync } from "node:crypto";
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { checksum } from "../desktop/description.ts";
import { putOut } from "../scripts/app-publish.ts";
import { appsOf, DOWNLOADS, readKey, seal, signedOf, signTexts, systems, tagOf, writeTexts, zipOf, type ReleaseSource } from "../scripts/app-release.ts";

const VERSION = "0.0.1", MINE = [tagOf(VERSION), appsOf(1)];
const gh = (...args: string[]) => execFileSync("gh", args, { encoding: "utf8", stdio: ["ignore", "pipe", "inherit"] });
const names = () => (JSON.parse(gh("release", "list", "--limit", "1000", "--json", "tagName,isDraft")) as { tagName: string; isDraft: boolean }[]);
/** The day's data as the apps and the site find it: the latest release, and its list of files by the open address. */
async function latest(): Promise<string> {
  const tag = gh("api", `repos/${process.env.GH_REPO}/releases/latest`, "-q", ".tag_name").trim();
  const answer = await fetch(`https://github.com/${process.env.GH_REPO}/releases/latest/download/manifest.json`), { day } = await answer.json() as { day: string };
  assert.equal(tag, `data-${day}`);
  return tag;
}
/** The two names, each once this run has made it. */
const made = new Set<string>();
let creations = 0;
/** Whatever is asked, it stays a draft: nothing gets a tag, and nobody else sees it. */
function draftsOnly(...args: string[]): string {
  if (args[1] === "edit") { console.log("Not done here:", args.join(" ")); return ""; }
  if (args[1] !== "create") return gh(...args);
  assert.ok(MINE.includes(args[2]), args[2]);
  made.add(args[2]);
  creations++;
  return gh(...args, ...(args.includes("--draft") ? [] : ["--draft"]));
}

const sums = Object.fromEntries([...systems.map((system) => [system, zipOf(system)]), ...Object.entries(DOWNLOADS)].map(([name, file]) => [name, checksum(readFileSync(join(process.argv[2], file)))]));
const base = mkdtempSync(join(tmpdir(), "whole-way-")), packages = process.argv[2], signed = join(base, "signed");
mkdirSync(signed);
const pair = () => generateKeyPairSync("ed25519"), first = pair(), open = (key: typeof first) => key.publicKey.export({ format: "der", type: "spki" }).toString("base64");
const source: ReleaseSource = { generation: 1, first: open(first), spare: open(pair()), feed: "https://127.0.0.1/" };
assert.ok(!names().some(({ tagName }) => MINE.includes(tagName)), "never on top of a real one");
const before = await latest();
try {
  const texts = writeTexts(VERSION, 1, packages, base), key = first.privateKey.export({ format: "der", type: "pkcs8" }).toString("base64");
  signTexts(texts, seal(texts), VERSION, readKey(key, source)).forEach((one, i) => writeFileSync(join(signed, signedOf(systems[i])), JSON.stringify(one)));
  putOut({ packages, signed, version: VERSION, news: "A trial, removed at once.", commit: process.env.GITHUB_SHA!, sums }, draftsOnly, source);
  const mine = names().filter(({ tagName }) => MINE.includes(tagName));
  assert.deepEqual(mine.map(({ isDraft }) => isDraft), [true, true]);
  // As "Re-run" would after a cut: it goes on with what's there, and makes nothing a second time.
  creations = 0;
  putOut({ packages, signed, version: VERSION, news: "Again.", commit: process.env.GITHUB_SHA!, sums }, draftsOnly, source);
  assert.equal(creations, 0);
  assert.equal(names().filter(({ tagName }) => MINE.includes(tagName)).length, 2);
  console.log("Put out as drafts, and whole");
} finally {
  // Only what this very run made, by its two names, and only as a draft.
  for (const { tagName, isDraft } of names()) if (isDraft && MINE.includes(tagName) && made.has(tagName)) gh("release", "delete", tagName, "--yes");
}
assert.ok(!names().some(({ tagName }) => MINE.includes(tagName)), "nothing is left of it");
assert.equal(await latest(), before);
console.log("PASS: both drafts are gone, and the latest release is still", before);
