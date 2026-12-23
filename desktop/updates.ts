// Looks for a newer version and puts it beside the ones there are, for the next start. What it takes is decided by the
// signature alone, not by where it came from.
import { execFile } from "node:child_process";
import { createPublicKey } from "node:crypto";
import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { promisify } from "node:util";
import { comesUp } from "./launch.ts";
import { hasRoom } from "./set-aside.ts";
import { highest, stage, tidy } from "./versions.ts";

/** Put in when a package is built. Without them it never looks for updates. */
export interface Source {
  /** The public key, as base64 of its SPKI form. */
  key: string;
  /** The address of the folder with the descriptions and archives, ending in "/". */
  feed: string;
}
interface Offer { sequence: number; version: string; file: string; size: number; signature: string }

/** Why there is one and it isn't taken. */
export class NotTaken extends Error {
  readonly why: "offline" | "no room" | "refused";
  constructor(why: "offline" | "no room" | "refused") {
    super(`Update not taken: ${why}`);
    this.why = why;
  }
}
/** Hears which version is on its way, and how much of it is here, in percent. */
export type Step = (version: string, percent: number) => void;

/** Unpacked, and with the archive beside it, a package needs this many times its size. */
const UNPACKED = 4;
/** Ours are about 125 MB. */
const LARGEST = 400e6;
/** A version that didn't start here twice isn't downloaded a third time; once can have been a slow moment. */
const TRIES = 2;
const run = promisify(execFile);

export function readSource(source: Source | null): Source | null {
  if (!source) return null;
  const feed = new URL(source.feed), here = feed.protocol === "http:" && feed.hostname === "127.0.0.1";
  if (feed.protocol !== "https:" && !here || !feed.pathname.endsWith("/")) throw new Error("Updates need an https folder");
  return source;
}

function readOffer(input: unknown): Offer {
  const { sequence, version, file, size, signature } = (input ?? {}) as Offer;
  const fits = Number.isSafeInteger(sequence) && sequence > 0 && Number.isSafeInteger(size) && size > 0 && size <= LARGEST &&
    typeof version === "string" && /^\d{1,5}(\.\d{1,5}){1,3}$/.test(version) && typeof file === "string" && /^[\w-][\w.-]*\.zip$/.test(file) && typeof signature === "string";
  if (!fits) throw new Error("The description of the update can't be read");
  return { sequence, version, file, size, signature };
}

/** Nothing came back, or no more of it. */
const offline = (): never => { throw new NotTaken("offline"); };

async function download(ask: typeof fetch, url: URL, size: number, far: (percent: number) => void): Promise<Buffer> {
  const answer = await ask(url, { signal: AbortSignal.timeout(30 * 60_000) }).catch(offline);
  if (!answer.ok || !answer.body) throw new Error(`The update answered ${answer.status}`);
  const parts: Uint8Array[] = [];
  let got = 0;
  const body = (answer.body as unknown as AsyncIterable<Uint8Array>)[Symbol.asyncIterator]();
  for (let next = await body.next().catch(offline); !next.done; next = await body.next().catch(offline)) {
    const part = next.value;
    // Not more than was said: the signature can only be looked at once all of it is here.
    if ((got += part.length) > size) throw new Error("The update is larger than it said");
    parts.push(part);
    far(Math.floor((got / size) * 100));
  }
  if (got !== size) throw new Error("The update didn't arrive whole");
  return Buffer.concat(parts);
}

/** With what each system brings along. */
export async function unpack(archive: string, slot: string): Promise<void> {
  if (process.platform === "darwin") await run("/usr/bin/ditto", ["-x", "-k", archive, slot]);
  else if (process.platform === "win32") await run(join(process.env.SystemRoot ?? "C:\\Windows", "System32", "tar.exe"), ["-xf", archive, "-C", slot]);
  else await run("unzip", ["-q", archive, "-d", slot]);
}

/** Starts it once out of sight, with an empty folder for its data in place of the person's. */
async function tried(archive: string, slot: string): Promise<void> {
  await unpack(archive, slot);
  const profile = await mkdtemp(join(tmpdir(), "stock-desk-trial-"));
  try {
    if (await comesUp(slot, [`--user-data-dir=${profile}`], true) !== "up") throw new Error("The new version didn't start");
  } finally {
    await rm(profile, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 }).catch(() => {});
  }
}

/** How often this version didn't start. */
async function failures(file: string, sequence: number): Promise<number> {
  const [of, times] = (await readFile(file, "utf8").catch(() => "")).split(" ").map(Number);
  return of === sequence ? times || 0 : 0;
}

/** What there is: the folder of the versions, the installed one's number, and the name of the one that's running, null for the installed. */
export interface Here { folder: string; own: number; running?: string | null }

interface Settings { check?: typeof tried; room?: typeof hasRoom; step?: Step }

/** The newer version's name once it's there for the next start; null if there is none. Throws, as `NotTaken` for the usual reasons, where there is one and it isn't taken. */
export async function takeUpdate({ folder, own, running }: Here, source: Source, ask: typeof fetch = fetch, { check = tried, room = hasRoom, step = () => {} }: Settings = {}): Promise<string | null> {
  const answer = await ask(new URL(`${process.platform}-${process.arch}.json`, source.feed), { signal: AbortSignal.timeout(30_000), cache: "no-store" }).catch(offline);
  if (answer.status === 404) return null;
  if (!answer.ok) throw new Error(`The updates answered ${answer.status}`);
  const { sequence, version, file: name, size, signature } = readOffer(await answer.json());
  if (sequence <= Math.max(own, await highest(folder))) return null;
  step(version, 0);
  const file = join(folder, "failed"), failed = await failures(file, sequence);
  if (failed >= TRIES) throw new NotTaken("refused");
  // Looked at before it's tried: a full disk is no fault of the version, and mustn't count against it.
  await mkdir(folder, { recursive: true });
  if (!await room(folder, size * UNPACKED)) throw new NotTaken("no room");
  const archive = await download(ask, new URL(name, source.feed), size, (percent) => step(version, percent));
  const key = createPublicKey({ key: Buffer.from(source.key, "base64"), format: "der", type: "spki" });
  await stage(folder, key, { sequence, archive, signature: Buffer.from(signature, "base64") }, async (zip, slot) => {
    // Written first, so that one that takes the computer down with it counts too.
    await writeFile(file, `${sequence} ${failed + 1}`);
    await check(zip, slot);
    await rm(file);
  }, running);
  await tidy(folder, running);
  return version;
}
