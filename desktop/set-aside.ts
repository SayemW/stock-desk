// A new version meets the person's data for the first time when it really opens, and may change its tables. So all of
// it is copied before, and put back if that version doesn't come up. Once it has, the copy goes: from then on what the
// person does is only in the new one.
import { constants } from "node:fs";
import { cp, mkdir, mkdtemp, readdir, readFile, rename, rm, stat, statfs, writeFile } from "node:fs/promises";
import { basename, join } from "node:path";
import { setTimeout as sleep } from "node:timers/promises";

/** Lists, prices and ratings; what the page keeps, such as screens, notes and alerts; and the port that this hangs on. */
const THINGS = ["data", "Local Storage", "server-port"];
/** The copy, with the name of the version it was made for beside the things. */
const COPY = "before-update", FOR = "for";
const CAME_UP = "came-up";
/** Free space that is left alone, in bytes. */
const SPARE = 500e6;
/** On Windows a file can stay held for a moment by one that has just ended. */
const PATIENT = { recursive: true, force: true, maxRetries: 20, retryDelay: 200 };

/** One that can't be read just now isn't missing: taken so, older data could be put over newer. */
const orMissing = <T>(missing: T) => (error: NodeJS.ErrnoException): T => {
  if (error.code === "ENOENT") return missing;
  throw error;
};
const textOf = (file: string) => readFile(file, "utf8").catch(orMissing(null));
const isThere = (file: string) => stat(file).then(() => true, orMissing(false));

/** Said by a version itself once its page is there, before anybody can do something in it. */
export async function cameUp(folder: string, slot: string): Promise<void> {
  await writeFile(join(folder, CAME_UP), slot, { flush: true });
}

export async function hasRoom(folder: string, bytes: number): Promise<boolean> {
  const { bavail, bsize } = await statfs(folder);
  return bytes + SPARE <= bavail * bsize;
}

async function sizeOf(path: string): Promise<number> {
  const about = await stat(path).catch(() => null);
  if (!about?.isDirectory()) return about?.size ?? 0;
  const sizes = await Promise.all((await readdir(path)).map((name) => sizeOf(join(path, name))));
  return sizes.reduce((sum, size) => sum + size, 0);
}

/** Before the version in `slot` opens. Nothing to do for one that has come up already. Throws where there's no room. */
export async function setAside(profile: string, folder: string, slot: string): Promise<void> {
  const name = basename(slot), copy = join(folder, COPY), unfinished = `${copy}.unfinished`;
  if (await textOf(join(folder, CAME_UP)) === name) return;
  await rm(unfinished, PATIENT);
  const sizes = await Promise.all(THINGS.map((thing) => sizeOf(join(profile, thing))));
  if (!await hasRoom(folder, sizes.reduce((sum, size) => sum + size, 0))) throw new Error("No room to set the data aside");
  await mkdir(unfinished);
  try {
    for (const thing of THINGS) {
      // Where the disk can, the copy shares its space with the original.
      if (await isThere(join(profile, thing))) await cp(join(profile, thing), join(unfinished, thing), { recursive: true, mode: constants.COPYFILE_FICLONE });
    }
    await writeFile(join(unfinished, FOR), name, { flush: true });
    // Only a whole one has the name.
    await rename(unfinished, copy);
  } catch (error) {
    await rm(unfinished, PATIENT).catch(() => {});
    throw error;
  }
}

/** Moves a file or folder; on Windows that has to wait for whoever still holds something in it. */
async function move(from: string, to: string, tries: number): Promise<void> {
  for (let left = tries; ; left--) try {
    return await rename(from, to);
  } catch (error) {
    if (left <= 1) throw error;
    await sleep(200);
  }
}

/** Throws the copy away, in an order in which it can never be put back again, however far this gets. */
export async function drop(folder: string): Promise<void> {
  const copy = join(folder, COPY);
  await rm(join(copy, FOR), PATIENT);
  await rm(copy, PATIENT).catch(() => {});
}

/**
 * Puts the data back if the version it was set aside for never came up, and otherwise throws the copy away. At every
 * start too: the computer may have gone off in between. Only for the one that has the lock. Nothing is removed before
 * its older state is in its place, and stopped anywhere it goes on the next time. If it throws there is still something
 * to put back, and the app mustn't open: what a person did now would be put over later.
 */
export async function settle(profile: string, folder: string, tries = 20): Promise<"put back" | "nothing"> {
  const copy = join(folder, COPY), name = await textOf(join(copy, FOR));
  if (name === null || name === await textOf(join(folder, CAME_UP))) {
    await drop(folder);
    return "nothing";
  }
  for (const thing of THINGS) {
    const mine = join(profile, thing), kept = join(copy, thing);
    if (!await isThere(kept)) continue;
    if (await isThere(mine)) await move(mine, join(await mkdtemp(join(copy, "changed-")), thing), tries);
    await move(kept, mine, tries);
  }
  await drop(folder);
  return "put back";
}
