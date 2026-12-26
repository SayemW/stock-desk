// What a release of the Mac and Windows apps is made of. The steps are app-show.ts, app-sign.ts and app-publish.ts,
// each started alone by .github/workflows/app-release.yml: only the second has the key, only the third may write.
import { createHash, createPrivateKey, createPublicKey, sign, type KeyObject } from "node:crypto";
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { checksum, contentOf, describe, readTrust, trusted, type Description, type Signed, type Trust } from "../desktop/description.ts";
import type { Source } from "../desktop/updates.ts";

export const SYSTEMS = { "darwin-arm64": "Mac with Apple silicon", "darwin-x64": "Mac with Intel", "win32-x64": "Windows" };
export type System = keyof typeof SYSTEMS;
export const systems = Object.keys(SYSTEMS) as System[];

/** What a person takes first. The names never change, so that a link to the newest release always finds them. */
export const DOWNLOADS = { mac: "Stock-Desk-Mac.dmg", windows: "Stock-Desk-Windows.exe" };
export const downloads = Object.values(DOWNLOADS);
/** Throws unless the packages and the first downloads are the very ones that were made. */
export function checkSums(packages: string, sums: Record<string, string>) {
  const made = [...systems.map((system) => [system, zipOf(system)]), ...Object.entries(DOWNLOADS)];
  const other = made.filter(([name, file]) => checksum(readFileSync(join(packages, file))) !== sums[name]);
  if (other.length) throw new Error(`Not what was made: ${other.map(([name]) => name).join(", ")}`);
}

/** The release whose files the apps of this generation read. It stays, and its files are changed last. */
export const appsOf = (generation: number) => `apps-${generation}`;
export const tagOf = (version: string) => `app-v${version}`;
export const zipOf = (system: string) => `Stock-Desk-${system}.zip`;
const textOf = (system: string) => `${system}.txt`;
export const signedOf = (system: string) => `${system}.json`;

export const versionNow = (): string => (JSON.parse(readFileSync("desktop/package.json", "utf8")) as { version: string }).version;
/** `rescuedBy` is the public half of the spare of the generation before: only for the version that brings a new generation, which that key signs. */
export type ReleaseSource = Source & { rescuedBy?: string };
/** Where the apps look and whose word they take; null as long as they don't look at all. */
export const sourceNow = () => JSON.parse(readFileSync("desktop/source.json", "utf8")) as ReleaseSource | null;

function needed(source: ReleaseSource | null): ReleaseSource {
  if (!source) throw new Error("The apps have no key yet: desktop/source.json is empty");
  return source;
}
/** The apps that a version is for: those of its own generation, or for a rescue those of the one before. */
function audience(source: ReleaseSource): Trust<KeyObject> {
  const own = readTrust(source);
  if (!source.rescuedBy) return own;
  // Which first key they had doesn't matter here: it can't sign for the next generation.
  return readTrust({ generation: source.generation - 1, first: source.first, spare: source.rescuedBy });
}

/** The part of news.md about this version. */
export function newsOf(version: string, news: string): string {
  const part = news.split(/^## /m).slice(1).find((one) => one.split("\n", 1)[0].trim() === version);
  const text = part?.slice(part.indexOf("\n") + 1).trim();
  if (!text) throw new Error(`desktop/news.md says nothing about ${version}`);
  return text;
}

/** Writes the texts to be signed beside each other, and returns them. */
export function writeTexts(version: string, generation: number, packages: string, folder: string): string[] {
  return systems.map((system) => {
    const text = describe(version, generation, system, readFileSync(join(packages, zipOf(system))));
    writeFileSync(join(folder, textOf(system)), text);
    return text;
  });
}
export const readTexts = (folder: string): string[] => systems.map((system) => readFileSync(join(folder, textOf(system)), "utf8"));
/** One checksum for all texts: what was shown is what's signed. */
export const seal = (texts: string[]): string => createHash("sha256").update(texts.join("\n")).digest("hex");

/** A private key as it's stored. Without the reason where that fails: node's own could show what was given. */
export function readPrivate(stored: string): KeyObject {
  try { return createPrivateKey({ key: Buffer.from(stored, "base64"), format: "der", type: "pkcs8" }); } catch { throw new Error("The key can't be read"); }
}
/** The private key, if the apps this version is for take its word. */
export function readKey(secret: string, from: ReleaseSource | null): KeyObject {
  const source = needed(from), { first, spare } = audience(source);
  const key = readPrivate(secret);
  if (!(source.rescuedBy ? spare : first).equals(createPublicKey(key))) throw new Error("The apps don't take this key's word");
  return key;
}

/** Signs what was shown for this version, and nothing else. */
export function signTexts(texts: string[], shown: string, version: string, key: KeyObject): Signed[] {
  if (seal(texts) !== shown || texts.length !== systems.length) throw new Error("These aren't the texts that were shown");
  if (texts.some((text, i) => contentOf(text).version !== version || contentOf(text).system !== systems[i])) throw new Error(`Not of version ${version}`);
  return texts.map((text) => ({ text, signature: sign(null, Buffer.from(text), key).toString("base64") }));
}

/** The descriptions as an app would read them, each held against its package. Without `packages` against none. */
export function checkSigned(folder: string, version: string, from: ReleaseSource | null, packages?: string): Description[] {
  const trust = audience(needed(from));
  return systems.map((system) => {
    const signed = JSON.parse(readFileSync(join(folder, signedOf(system)), "utf8")) as Signed, said = trusted(signed, trust, system);
    if (said.version !== version) throw new Error(`The description for ${system} is of ${said.version}`);
    if (packages && describe(version, said.generation, system, readFileSync(join(packages, zipOf(system)))) !== signed.text) throw new Error(`The package for ${system} isn't the one described`);
    return said;
  });
}
/** The release that the apps read which this version is for. */
export const appsFor = (source: ReleaseSource | null) => appsOf(audience(needed(source)).generation);
