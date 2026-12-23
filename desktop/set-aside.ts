// A new version meets the person's data for the first time when it really opens, and may change its tables. So all of
// it is copied before, and put back if that version doesn't come up. Once it has, the copy goes: from then on what the
// person does is only in the new one.
import { constants } from "node:fs";
import { cp, mkdir, readdir, readFile, rename, rm, stat, statfs, writeFile } from "node:fs/promises";
import { basename, join } from "node:path";

/** Lists, prices and ratings; what the page keeps, such as screens, notes and alerts; and the port that this hangs on. */
const THINGS = ["data", "Local Storage", "server-port"];
/** The copy, with the name of the version it was made for beside the things. */
const COPY = "before-update", FOR = "for";
const CAME_UP = "came-up";
/** Free space that is left alone, in bytes. */
const SPARE = 500e6;
/** On Windows a file can stay held for a moment by one that has just ended. */
const PATIENT = { recursive: true, force: true, maxRetries: 20, retryDelay: 200 };

const textOf = (file: string) => readFile(file, "utf8").catch(() => null);
const isThere = (file: string) => stat(file).then(() => true, () => false);

/** Said by a version itself once its page is there, before anybody can do something in it. */
export async function cameUp(folder: string, slot: string): Promise<void> {
  await writeFile(join(folder, CAME_UP), slot);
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
    await writeFile(join(unfinished, FOR), name);
    // Only a whole one has the name.
    await rename(unfinished, copy);
  } catch (error) {
    await rm(unfinished, PATIENT).catch(() => {});
    throw error;
  }
}

/**
 * Puts the data back if the version it was set aside for never came up, and otherwise throws the copy away. At every
 * start too: the computer may have gone off in between. Stopped halfway, it goes on the next time, as each thing leaves the copy as it's put back.
 */
export async function settle(profile: string, folder: string): Promise<"put back" | "nothing"> {
  const copy = join(folder, COPY), name = await textOf(join(copy, FOR));
  if (name === null || name === await textOf(join(folder, CAME_UP))) {
    await rm(copy, PATIENT);
    return "nothing";
  }
  for (const thing of THINGS) {
    if (!await isThere(join(copy, thing))) continue;
    await rm(join(profile, thing), PATIENT);
    await rename(join(copy, thing), join(profile, thing));
  }
  await rm(copy, PATIENT);
  return "put back";
}
