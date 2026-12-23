// What a person has is there again as it was after a new version that didn't come up, and never overwritten after one that did.
import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import { chmod, mkdir, mkdtemp, readdir, readFile, rename, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { cameUp, drop, setAside, settle } from "../desktop/set-aside.ts";

async function person() {
  const profile = await mkdtemp(join(tmpdir(), "stock-desk-aside-")), folder = join(profile, "versions");
  await mkdir(join(profile, "data"));
  await mkdir(join(profile, "Local Storage", "leveldb"), { recursive: true });
  await mkdir(folder);
  const files = { lists: join(profile, "data", "stock-desk.sqlite"), screens: join(profile, "Local Storage", "leveldb", "1.log"), port: join(profile, "server-port") };
  const write = async (text: string) => { for (const file of Object.values(files)) await writeFile(file, text); };
  const read = async () => Promise.all(Object.values(files).map((file) => readFile(file, "utf8")));
  await write("old");
  return { profile, folder, files, write, read, slot: join(folder, "version-b") };
}
const all = (text: string) => [text, text, text];

test("after a version that didn't come up everything is as before", async () => {
  const { profile, folder, write, read, slot } = await person();
  await setAside(profile, folder, slot);
  await write("changed by the new one");
  await writeFile(join(profile, "data", "a-new-table"), "");
  assert.equal(await settle(profile, folder), "put back");
  assert.deepEqual(await read(), all("old"));
  assert.ok(!existsSync(join(profile, "data", "a-new-table")));
  assert.deepEqual(await readdir(folder), []);
  assert.equal(await settle(profile, folder), "nothing");
});

test("once it has come up, nothing older is put back, not even if the one that opened it was ended", async () => {
  const { profile, folder, write, read, slot } = await person();
  await setAside(profile, folder, slot);
  await cameUp(folder, "version-b");
  await write("a new list");
  assert.equal(await settle(profile, folder), "nothing");
  assert.deepEqual(await read(), all("a new list"));
  assert.deepEqual(await readdir(folder), ["came-up"], "the copy is gone");
  await setAside(profile, folder, slot);
  assert.deepEqual(await readdir(folder), ["came-up"], "its later starts copy nothing");
  await setAside(profile, folder, join(folder, "version-c"));
  await write("changed by the third");
  assert.equal(await settle(profile, folder), "put back");
  assert.deepEqual(await read(), all("a new list"));
});

test("putting back that was cut off goes on, and a copy that isn't whole is never used", async () => {
  const { profile, folder, files, write, read, slot } = await person();
  await setAside(profile, folder, slot);
  await write("changed");
  // Cut off after the first thing, and within the second: what was changed is away, and the older state not yet there.
  await rm(join(profile, "data"), { recursive: true });
  await rename(join(folder, "before-update", "data"), join(profile, "data"));
  await rm(join(profile, "Local Storage"), { recursive: true });
  assert.equal(await settle(profile, folder), "put back");
  assert.deepEqual(await read(), all("old"));

  await mkdir(join(folder, "before-update.unfinished", "data"), { recursive: true });
  assert.equal(await settle(profile, folder), "nothing");
  await setAside(profile, folder, slot);
  await writeFile(files.port, "changed");
  await settle(profile, folder);
  assert.deepEqual(await read(), all("old"));
});

test("where it can't be put back, nothing is lost or half done, and it's put back the next time", { skip: process.platform === "win32" }, async () => {
  const { profile, folder, write, read, slot } = await person();
  await setAside(profile, folder, slot);
  await write("changed");
  await chmod(profile, 0o500);
  await assert.rejects(settle(profile, folder, 1));
  await chmod(profile, 0o700);
  assert.deepEqual(await read(), all("changed"));
  assert.equal(await settle(profile, folder), "put back");
  assert.deepEqual(await read(), all("old"));
});

test("a name that can't be read just now isn't taken for a missing one", { skip: process.platform === "win32" }, async () => {
  const { profile, folder, write, read, slot } = await person();
  await setAside(profile, folder, slot);
  await write("mine");
  for (const file of [join(folder, "before-update", "for"), join(folder, "came-up")]) {
    if (file.endsWith("came-up")) await cameUp(folder, "version-b");
    await chmod(file, 0o000);
    await assert.rejects(settle(profile, folder), { code: "EACCES" });
    await chmod(file, 0o600);
    assert.deepEqual(await read(), all("mine"));
  }
  assert.equal(await settle(profile, folder), "nothing", "it had come up");
  assert.deepEqual(await read(), all("mine"));
});

test("a copy that is dropped is never put back, also if only its name could be removed", async () => {
  const { profile, folder, write, read, slot } = await person();
  await setAside(profile, folder, slot);
  await write("mine");
  await rm(join(folder, "before-update", "for"));
  assert.equal(await settle(profile, folder), "nothing");
  await setAside(profile, folder, slot);
  await drop(folder);
  assert.equal(await settle(profile, folder), "nothing");
  assert.deepEqual(await read(), all("mine"));
});

test("a first start has nothing to set aside, and that is no fault", async () => {
  const profile = await mkdtemp(join(tmpdir(), "stock-desk-aside-")), folder = join(profile, "versions");
  await mkdir(folder);
  await setAside(profile, folder, join(folder, "version-a"));
  assert.equal(await settle(profile, folder), "put back");
  assert.deepEqual(await readdir(profile), ["versions"]);
});
