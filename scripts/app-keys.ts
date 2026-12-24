// Makes the two keys that sign the apps' versions. The owner runs it on their own computer:
//   node scripts/app-keys.ts SPARE_FILE
//   node scripts/app-keys.ts SPARE_FILE again     a new pair, if the first key is lost or known to others
// It needs `gh`, signed in as the owner. The first key goes straight to GitHub, into the environment "app-release",
// and is neither shown nor written to the disk. The spare goes into SPARE_FILE, for a password manager; after
// that the file has to go. What is printed at the end is public, and belongs into desktop/source.json.
import { execFileSync } from "node:child_process";
import { createPublicKey, generateKeyPairSync, sign, verify, type KeyObject } from "node:crypto";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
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
/** Throws where there are keys already, or for a second pair none yet. */
function lookFirst(file: string, isAgain: boolean, ask: Gh, source: ReleaseSource | null) {
  if (source && !isAgain) throw new Error("The apps have their keys already: see desktop/source.json");
  if (!source && isAgain) throw new Error("There are no keys yet to follow");
  if (existsSync(file)) throw new Error(`${file} is there already, and may be a spare key`);
  const there = JSON.parse(ask(["secret", "list", ...AT, "--json", "name"])) as { name: string }[];
  if (!isAgain && there.some(({ name }) => name === NAME)) throw new Error("There is a key at GitHub already. Nothing was changed");
}

/** Returns what belongs into desktop/source.json. */
export function makeKeys(file: string, { isAgain = false, ask = gh, source = sourceNow() }: { isAgain?: boolean; ask?: Gh; source?: ReleaseSource | null } = {}): ReleaseSource {
  lookFirst(file, isAgain, ask, source);
  const first = secret(generateKeyPairSync("ed25519").privateKey), half = proven(first);
  // The spare first: without it, there must be no key in use.
  writeFileSync(file, `${secret(generateKeyPairSync("ed25519").privateKey)}\n`, { mode: 0o600, flag: "wx" });
  const spare = proven(readFileSync(file, "utf8"));
  // Without the reason, as it could show what was given.
  try { ask(["secret", "set", NAME, ...AT], first); } catch { throw new Error(`GitHub didn't take the first key. The spare in ${file} belongs to nothing: delete it and start again`); }
  return { generation: (source?.generation ?? 0) + 1, first: half, spare, ...(source && { rescuedBy: source.spare }), feed: FEED };
}

if (import.meta.main) {
  const [file, how] = process.argv.slice(2);
  if (!file || how && how !== "again") throw new Error("Say where the spare key goes, as: node scripts/app-keys.ts spare-key.txt");
  const made = makeKeys(file, { isAgain: how === "again" });
  console.log(`Both keys work, and the first is at GitHub.\n\nThe spare key is in ${resolve(file)}\nPut what's in it into your password manager, then delete the file and empty the bin.\n\nThis is public, for desktop/source.json:\n${JSON.stringify(made, null, 2)}`);
}
