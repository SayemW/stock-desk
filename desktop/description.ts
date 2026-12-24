// The short description of a version for one kind of computer: all that's ever signed. The app reads nothing of a
// version, and downloads nothing, before one of its keys says that this text is ours.
import { createHash, createPublicKey, verify, type KeyObject } from "node:crypto";

/** Changes with the form of the text, so that nothing signed for another purpose passes. */
const FORMAT = "stock-desk-version-2";
/** Ours are about 125 MB. */
const LARGEST = 400e6;
/** One for all versions, and a spare that is kept apart; both change together, by a version that one of them signed. */
const KEYS_AT_MOST = 2;

export interface Description { sequence: number; version: string; size: number; sha256: string }
export interface Signed { text: string; signature: string }

const PART = 1000;
/** 0.5.0 is 5000: a version has one number, whoever builds it, and a later one a higher. */
export function sequenceOf(version: string): number {
  const parts = /^(0|[1-9]\d{0,2})\.(0|[1-9]\d{0,2})\.(0|[1-9]\d{0,2})$/.exec(version)?.slice(1).map(Number);
  const sequence = parts ? parts.reduce((sum, part) => sum * PART + part, 0) : 0;
  if (sequence < 1) throw new Error("A version is three numbers, as 0.5.0");
  return sequence;
}

export const checksum = (archive: Uint8Array) => createHash("sha256").update(archive).digest("hex");
export const systemOf = (platform: string = process.platform, arch: string = process.arch) => `${platform}-${arch}`;
/** Where a version's package lies, below the folder of all releases. */
export const packageOf = (version: string, system: string) => `app-v${version}/Stock-Desk-${system}.zip`;
/** Where the newest description lies. */
export const newestOf = (system: string) => `apps/${system}.json`;

/** What is signed, to the last byte. */
export const describe = (version: string, system: string, archive: Uint8Array): string =>
  JSON.stringify({ format: FORMAT, system, sequence: sequenceOf(version), version, size: archive.length, sha256: checksum(archive) });

/** The keys, as base64 of their SPKI form. */
export function readKeys(keys: readonly string[]): KeyObject[] {
  const read = keys.map((key) => createPublicKey({ key: Buffer.from(key, "base64"), format: "der", type: "spki" }));
  if (!read.length || read.length > KEYS_AT_MOST || read.some((key) => key.asymmetricKeyType !== "ed25519")) throw new Error("Updates need one or two keys of ours");
  return read;
}

/** The description, if one of the keys has signed it and it's for this kind of computer. */
export function trusted(input: unknown, keys: readonly KeyObject[], system = systemOf()): Description {
  const { text, signature } = (input ?? {}) as Signed;
  if (typeof text !== "string" || typeof signature !== "string" || !keys.some((key) => verify(null, Buffer.from(text), key, Buffer.from(signature, "base64")))) throw new Error("Untrusted update");
  const { format, system: of, sequence, version, size, sha256 } = JSON.parse(text) as Description & { format: string; system: string };
  if (format !== FORMAT || of !== system) throw new Error("The update is for something else");
  const fits = sequence === sequenceOf(version) && Number.isSafeInteger(size) && size > 0 && size <= LARGEST && /^[\da-f]{64}$/.test(sha256);
  if (!fits) throw new Error("The description of the update can't be read");
  return { sequence, version, size, sha256 };
}
