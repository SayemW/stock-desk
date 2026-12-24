import assert from "node:assert/strict";
import { generateKeyPairSync, sign } from "node:crypto";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { chosen, revert, signedDescription, stage } from "../desktop/versions.ts";

test("a corrupt, replayed or unstartable update leaves the working app selected", async t => {
  const folder = await mkdtemp(join(tmpdir(), "versions-"));
  t.after(() => rm(folder, { recursive: true, force: true }));
  const { publicKey, privateKey } = generateKeyPairSync("ed25519");
  const delivery = (sequence: number) => {
    const archive = Buffer.from("fixture " + sequence);
    return { sequence, archive, signature: sign(null, signedDescription(sequence, archive), privateKey) };
  };
  let opened = 0;
  const probe = async (file: string, slot: string) => {
    opened++;
    await writeFile(join(slot, "app"), await readFile(file));
  };
  assert.equal(await chosen(folder), null);
  await stage(folder, publicKey, delivery(1), probe);
  const first = await chosen(folder);
  assert.ok(first);
  const update = delivery(2);
  const other = generateKeyPairSync("ed25519");
  await assert.rejects(stage(folder, other.publicKey, update, probe), /Untrusted/);
  await assert.rejects(stage(folder, publicKey, { ...update, sequence: 3 }, probe), /Untrusted/);
  await assert.rejects(stage(folder, publicKey, { ...update, archive: Buffer.alloc(0) }, probe), /Untrusted/);
  await assert.rejects(stage(folder, publicKey, delivery(1), probe), /already used/);
  assert.equal(opened, 1);
  await assert.rejects(stage(folder, publicKey, update, async (file, slot) => {
    await probe(file, slot);
    throw Error("Failed launch");
  }), /Failed launch/);
  assert.equal(await chosen(folder), first);
  await stage(folder, publicKey, update, probe);
  assert.notEqual(await chosen(folder), first);
  await revert(folder);
  assert.equal(await chosen(folder), first);
  assert.equal(await readFile(join(first, "app"), "utf8"), "fixture 1");
  await assert.rejects(stage(folder, publicKey, update, probe), /already used/);
});
