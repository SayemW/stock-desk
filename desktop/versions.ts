// A full, separate bundle for both page-only and Electron updates. Never patch a
// running app or edit files inside a Mac signature. Only the launcher selects a slot.
import { createHash, verify, type KeyObject } from "node:crypto";
import { mkdir, mkdtemp, readdir, readFile, rename, rm, writeFile } from "node:fs/promises";
import { basename, join } from "node:path";

export interface Delivery {
  sequence: number;
  archive: Uint8Array;
  signature: Uint8Array;
}

export function signedDescription(sequence: number, archive: Uint8Array) {
  if (!Number.isSafeInteger(sequence) || sequence < 1) throw Error("Invalid version");
  const digest = createHash("sha256").update(archive).digest("hex");
  return Buffer.from(JSON.stringify(["stock-desk-v1", process.platform, process.arch, sequence, digest]));
}

interface Selection {
  high: number;
  current: string | null;
  previous: string | null;
}

// Damaged, it's as if nothing had been stored: the installed version opens, and updates start again from there.
function readSelection(raw: string): Selection | null {
  try {
    const { high, current, previous } = JSON.parse(raw) as Selection;
    const slots = [current, previous].every(slot => slot === null || typeof slot === "string" && /^version-[a-zA-Z0-9]+$/.test(slot));
    return slots && Number.isSafeInteger(high) && high > 0 ? { high, current, previous } : null;
  } catch {
    return null;
  }
}

async function selection(folder: string): Promise<Selection> {
  const file = join(folder, "active.json");
  const raw = await readFile(file, "utf8").catch(error => {
    if (error.code === "ENOENT") return null;
    throw error;
  });
  if (raw === null) return { high: 0, current: null, previous: null };
  return readSelection(raw) ?? { high: 0, current: null, previous: null };
}

async function select(folder: string, state: Selection) {
  const scratch = await mkdtemp(join(folder, "pending-"));
  const next = join(scratch, "next");
  try {
    await writeFile(next, JSON.stringify(state), { flag: "wx", flush: true });
    await rename(next, join(folder, "active.json"));
  } finally {
    await rm(scratch, { recursive: true, force: true }).catch(() => {});
  }
}

export async function chosen(folder: string) {
  const { current } = await selection(folder);
  return current && join(folder, current);
}

/** The one to go back to; null for the installed one. */
export async function before(folder: string) {
  const { previous } = await selection(folder);
  return previous && join(folder, previous);
}

/** The number of the newest version that was ever taken here, also of one that didn't start; 0 without any. */
export const highest = async (folder: string): Promise<number> => (await selection(folder)).high;

/** Removes all versions but the newest, the one to go back to and the one that's running. */
export async function tidy(folder: string, running: string | null = null) {
  const { current, previous } = await selection(folder);
  const old = (await readdir(folder)).filter(name => name.startsWith("version-") && ![current, previous, running].includes(name));
  // One that is still running can't go on Windows; it goes the next time.
  for (const name of old) await rm(join(folder, name), { recursive: true, force: true }).catch(() => {});
}

// Called by one launcher at a time. Its trusted public key is independent of the
// download. `running` is the slot in use, null for the installed bundle: that one has
// proved itself, so it's the one to go back to. The probe must use a disposable profile and succeed before selection.
export async function stage(folder: string, key: KeyObject, delivery: Delivery,
  unpackAndCheck: (archive: string, slot: string) => Promise<void>, running?: string | null) {
  const { sequence, signature } = delivery;
  const bytes = Buffer.from(delivery.archive);
  if (key.type !== "public" || key.asymmetricKeyType !== "ed25519" ||
      !verify(null, signedDescription(sequence, bytes), key, signature)) throw Error("Untrusted update");
  const old = await selection(folder);
  if (sequence <= old.high) throw Error("Version already used");
  await mkdir(folder, { recursive: true });
  const slot = await mkdtemp(join(folder, "version-"));
  const file = join(slot, "download.zip");
  try {
    await writeFile(file, bytes, { flag: "wx" });
    await unpackAndCheck(file, slot);
    await rm(file);
    await select(folder, { high: sequence, current: basename(slot), previous: running === undefined ? old.current : running });
  } catch (error) {
    await rm(slot, { recursive: true, force: true }).catch(() => {});
    throw error;
  }
}

// A null selection starts the original installed bundle. Keep the high-water
// mark so a rollback never permits an older download to be replayed.
export async function revert(folder: string) {
  const old = await selection(folder);
  if (old.current === null) return;
  await select(folder, { high: old.high, current: old.previous, previous: null });
}
