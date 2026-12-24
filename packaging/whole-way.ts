// The release's own scripts at the real GitHub, with keys made here and drafts alone; all of it is removed at the end.
//   GH_TOKEN=... GH_REPO=... node packaging/whole-way.ts PACKAGES
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { generateKeyPairSync } from "node:crypto";
import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { putOut } from "../scripts/app-publish.ts";
import { appsOf, readKey, seal, signedOf, signTexts, systems, tagOf, writeTexts, type ReleaseSource } from "../scripts/app-release.ts";

const VERSION = "0.0.1", MINE = [tagOf(VERSION), appsOf(1)];
const gh = (...args: string[]) => execFileSync("gh", args, { encoding: "utf8", stdio: ["ignore", "pipe", "inherit"] });
const names = () => (JSON.parse(gh("release", "list", "--limit", "1000", "--json", "tagName,isDraft")) as { tagName: string; isDraft: boolean }[]);
const latest = () => gh("api", `repos/${process.env.GH_REPO}/releases/latest`, "-q", ".tag_name").trim();
/** Whatever is asked, it stays a draft: nothing gets a tag, and nobody else sees it. */
function draftsOnly(...args: string[]): string {
  if (args[1] === "edit") { console.log("Not done here:", args.join(" ")); return ""; }
  return gh(...args, ...(args[1] === "create" && !args.includes("--draft") ? ["--draft"] : []));
}

const base = mkdtempSync(join(tmpdir(), "whole-way-")), packages = process.argv[2], signed = join(base, "signed");
mkdirSync(signed);
const pair = () => generateKeyPairSync("ed25519"), first = pair(), open = (key: typeof first) => key.publicKey.export({ format: "der", type: "spki" }).toString("base64");
const source: ReleaseSource = { generation: 1, first: open(first), spare: open(pair()), feed: "https://127.0.0.1/" };
assert.ok(!names().some(({ tagName }) => MINE.includes(tagName)), "never on top of a real one");
const before = latest();
try {
  const texts = writeTexts(VERSION, 1, packages, base), key = first.privateKey.export({ format: "der", type: "pkcs8" }).toString("base64");
  signTexts(texts, seal(texts), VERSION, readKey(key, source)).forEach((one, i) => writeFileSync(join(signed, signedOf(systems[i])), JSON.stringify(one)));
  putOut({ packages, signed, version: VERSION, news: "A trial, removed at once.", commit: process.env.GITHUB_SHA! }, draftsOnly, source);
  const mine = names().filter(({ tagName }) => MINE.includes(tagName));
  assert.deepEqual(mine.map(({ isDraft }) => isDraft), [true, true]);
  assert.throws(() => putOut({ packages, signed, version: VERSION, news: "Again.", commit: process.env.GITHUB_SHA! }, draftsOnly, source), /already/);
  assert.equal(latest(), before);
  console.log("PASS: put out as drafts, whole, and the latest release is still", before);
} finally {
  // Only drafts of the two names this script made.
  for (const { tagName, isDraft } of names()) if (isDraft && MINE.includes(tagName)) gh("release", "delete", tagName, "--yes");
  console.log("Left of it:", names().filter(({ tagName }) => MINE.includes(tagName)).length);
}
