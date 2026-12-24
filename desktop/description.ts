// The short description of a version for one kind of computer: all that's ever signed. The app reads nothing of a
// version, and downloads nothing, before one of its keys says that this text is ours.
import { createHash, createPublicKey, verify, type KeyObject } from "node:crypto";

/** The signed text begins with this line, so that nothing signed for another purpose passes for a version. */
const FIRST_LINE = "stock-desk update 1\n";
/** Ours are about 125 MB. */
const LARGEST = 400e6;

/**
 * Whose word an app takes. The first key signs versions of the app's own generation, and the spare, kept apart, only of
 * the next one: that brings new keys. A higher generation goes before any number, so whoever has the first key alone
 * can't give out one that no later version would get past.
 */
export interface Trust<Key = string> { generation: number; first: Key; spare: Key }
export interface Description { generation: number; version: string; size: number; sha256: string; /** Higher for a later one. */ order: number }
export interface Signed { text: string; signature: string }

const PART = 1000, MOST_GENERATIONS = 1000;
const isGeneration = (n: unknown): n is number => Number.isInteger(n) && (n as number) > 0 && (n as number) < MOST_GENERATIONS;
/** 0.5.0 of the first generation is 1000005000: a version has one number, whoever builds it, and a later one a higher. */
export function orderOf(version: string, generation: number): number {
  const parts = /^(0|[1-9]\d{0,2})\.(0|[1-9]\d{0,2})\.(0|[1-9]\d{0,2})$/.exec(version)?.slice(1).map(Number);
  if (!parts?.some(Boolean)) throw new Error("A version is three numbers, as 0.5.0");
  if (!isGeneration(generation)) throw new Error("A generation is a number from 1 on");
  return [generation, ...parts].reduce((sum, part) => sum * PART + part, 0);
}

export const checksum = (archive: Uint8Array) => createHash("sha256").update(archive).digest("hex");
export const systemOf = (platform: string = process.platform, arch: string = process.arch) => `${platform}-${arch}`;
/** Where a version's package lies, below the folder of all releases. */
export const packageOf = (version: string, system: string) => `app-v${version}/Stock-Desk-${system}.zip`;
/** Where an app of this generation looks for the newest description. Each generation has its own place, and in that of the one before stays the version that led on: an app that was closed for months finds it. */
export const newestOf = (system: string, generation: number) => `apps-${generation}/${system}.json`;

/** What is signed, to the last byte. */
export const describe = (version: string, generation: number, system: string, archive: Uint8Array): string => {
  orderOf(version, generation);
  return FIRST_LINE + JSON.stringify({ system, generation, version, size: archive.length, sha256: checksum(archive) });
};

/** What a text says, without looking at who says it. */
export const contentOf = (text: string) => JSON.parse(text.slice(FIRST_LINE.length)) as Omit<Description, "order"> & { system: string };

function readKey(key: string): KeyObject {
  const read = createPublicKey({ key: Buffer.from(key, "base64"), format: "der", type: "spki" });
  if (read.asymmetricKeyType !== "ed25519") throw new Error("Updates need keys of our kind");
  return read;
}
/** The keys, as base64 of their SPKI form. */
export function readTrust({ generation, first, spare }: Trust): Trust<KeyObject> {
  if (!isGeneration(generation)) throw new Error("A generation is a number from 1 on");
  if (first === spare) throw new Error("The spare is a key of its own");
  return { generation, first: readKey(first), spare: readKey(spare) };
}

/** The description, if a key of ours signed these very bytes, with the right to, and it's for this kind of computer. */
export function trusted(input: unknown, { generation: own, first, spare }: Trust<KeyObject>, system = systemOf()): Description {
  const { text, signature } = (input ?? {}) as Signed;
  if (typeof text !== "string" || typeof signature !== "string") throw new Error("Untrusted update");
  // Nothing of the text is read before this.
  const has = (key: KeyObject) => verify(null, Buffer.from(text), key, Buffer.from(signature, "base64")), allowed = has(first) ? own : has(spare) ? own + 1 : 0;
  if (!allowed) throw new Error("Untrusted update");
  if (!text.startsWith(FIRST_LINE)) throw new Error("The update is for something else");
  const { system: of, generation, version, size, sha256 } = contentOf(text);
  if (of !== system) throw new Error("The update is for something else");
  if (generation !== allowed) throw new Error("Untrusted update: that key can't sign for this generation");
  if (!Number.isSafeInteger(size) || size <= 0 || size > LARGEST || !/^[\da-f]{64}$/.test(sha256)) throw new Error("The description of the update can't be read");
  return { generation, version, size, sha256, order: orderOf(version, generation) };
}
