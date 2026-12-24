// Makes the two keys that sign the apps' versions. The owner runs it on their own computer:
//   node scripts/app-keys.ts SPARE_FILE
//   node scripts/app-keys.ts SPARE_FILE OLD_SPARE_FILE     a new pair, if the first key is lost or known to others
// It needs `gh`, signed in as the owner. The first key goes straight to GitHub, into the environment "app-release",
// and is neither shown nor written to the disk. The spare goes into SPARE_FILE, for a password manager; after
// that the file has to go. What is printed at the end is public, and belongs into desktop/source.json.
import { execFileSync } from "node:child_process";
import { createPublicKey, generateKeyPairSync, sign, verify, type KeyObject } from "node:crypto";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { readPrivate, sourceNow, type ReleaseSource } from "./app-release.ts";

const REPOSITORY = "SayemW/stock-desk", ENVIRONMENT = "app-release", NAME = "APP_KEY";
const FEED = `https://github.com/${REPOSITORY}/releases/download/`;
/** Runs `gh`, with `input` where a secret goes in: in an argument, other programs could read it. */
export type Gh = (args: string[], input?: string) => string;
const gh: Gh = (args, input = "") => execFileSync("gh", args, { encoding: "utf8", input, stdio: ["pipe", "pipe", "inherit"] });

const open = (key: KeyObject) => key.export({ format: "der", type: "spki" }).toString("base64");
const secret = (key: KeyObject) => key.export({ format: "der", type: "pkcs8" }).toString("base64");
/** The public half of a key as it's stored, once it has signed something that the half confirms. */
function proven(stored: string): string {
  const key = readPrivate(stored), half = createPublicKey(key), words = Buffer.from("a trial");
  if (!verify(null, words, half, sign(null, words, key))) throw new Error("A key doesn't work. Start again");
  return open(half);
}

const AT = ["--env", ENVIRONMENT, "--repo", REPOSITORY];
/** With `~` as the person's own folder, which not every Windows shell fills in. */
export const placeOf = (file: string) => resolve(file.replace(/^~(?=[\\/])/, homedir()));
/** Whether it lies in a folder that git looks after, from where it could get to where all can read it. */
function isInGit(file: string): boolean {
  for (let folder = dirname(resolve(file)); ; folder = dirname(folder)) {
    if (existsSync(join(folder, ".git"))) return true;
    if (folder === dirname(folder)) return false;
  }
}

/** The public half of the spare in this file; with a plain word where there is none. */
function oldSpare(file: string): string | null {
  if (!existsSync(file)) throw new Error(`There is no file ${file}. The new keys need the old spare: put it from your password manager into a file and name that. Nothing was changed`);
  try { return proven(readFileSync(file, "utf8")); } catch { return null; }
}

/** Throws where there are keys already. A second pair needs the old spare: without it, no app would ever believe the new keys. */
function lookFirst(file: string, old: string | undefined, ask: Gh, source: ReleaseSource | null) {
  if (isInGit(file)) throw new Error("The spare mustn't lie in a project's folder, where it could be published. Name a place outside, as ~/spare-key.txt");
  if (source && !old) throw new Error("The apps have their keys already: see desktop/source.json");
  if (old && (oldSpare(old) ?? "") !== source?.spare) throw new Error(`${old} isn't the spare that the apps know. Nothing was changed`);
  if (existsSync(file)) throw new Error(`${file} is there already, and may be a spare key`);
  const there = JSON.parse(ask(["secret", "list", ...AT, "--json", "name"])) as { name: string }[];
  if (!old && there.some(({ name }) => name === NAME)) throw new Error("There is a key at GitHub already. Nothing was changed");
}

/** Returns what belongs into desktop/source.json. */
export function makeKeys(file: string, { old, ask = gh, source = sourceNow() }: { old?: string; ask?: Gh; source?: ReleaseSource | null } = {}): ReleaseSource {
  lookFirst(file, old, ask, source);
  const first = secret(generateKeyPairSync("ed25519").privateKey), half = proven(first);
  // The spare first: without it, there must be no key in use.
  writeFileSync(file, `${secret(generateKeyPairSync("ed25519").privateKey)}\n`, { mode: 0o600, flag: "wx" });
  const spare = proven(readFileSync(file, "utf8"));
  // Without the reason, as it could show what was given.
  try { ask(["secret", "set", NAME, ...AT], first); } catch { throw new Error(`GitHub didn't take the first key. The spare in ${file} belongs to nothing: delete it and start again`); }
  return { generation: (source?.generation ?? 0) + 1, first: half, spare, ...(source && { rescuedBy: source.spare }), feed: FEED };
}

if (import.meta.main) {
  const [file, old] = process.argv.slice(2).map(placeOf);
  try {
    if (!file) throw new Error("Say where the spare key goes, as: node scripts/app-keys.ts ~/spare-key.txt");
    const made = makeKeys(file, { old });
    console.log(["Both keys work. The first is at GitHub, and nobody can read it there, you neither.", "",
      `The spare key is in this file: ${file}`, "1. Open it and put the line in it into your password manager, as \"Stock Desk spare key\".", "2. Look whether the whole line is there.", "3. Delete the file, and empty the bin.",
      "Never send the spare to anybody, nor to an agent.", "", "The rest is public. Send it to whoever puts it into desktop/source.json:", JSON.stringify(made, null, 2)].join("\n"));
  } catch (error) {
    // The sentence alone, without the lines of code around it.
    console.error(`Not done: ${(error as Error).message}.`);
    process.exitCode = 1;
  }
}
