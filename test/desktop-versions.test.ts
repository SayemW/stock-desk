import assert from "node:assert/strict";
import { generateKeyPairSync, sign, type KeyObject } from "node:crypto";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { checksum, describe, readKeys, sequenceOf, systemOf, trusted } from "../desktop/description.ts";
import { chosen, revert, stage } from "../desktop/versions.ts";

const signed = (text: string, key: KeyObject) => ({ text, signature: sign(null, Buffer.from(text), key).toString("base64") });

test("a corrupt, replayed or unstartable update leaves the working app selected", async t => {
  const folder = await mkdtemp(join(tmpdir(), "versions-"));
  t.after(() => rm(folder, { recursive: true, force: true }));
  const { publicKey, privateKey } = generateKeyPairSync("ed25519"), keys = [publicKey];
  const delivery = (number: number) => {
    const archive = Buffer.from("fixture " + number);
    return { archive, description: signed(describe(`0.${number}.0`, systemOf(), archive), privateKey) };
  };
  let opened = 0;
  const probe = async (file: string, slot: string) => {
    opened++;
    await writeFile(join(slot, "app"), await readFile(file));
  };
  assert.equal(await chosen(folder), null);
  await stage(folder, keys, delivery(1), probe);
  const first = await chosen(folder);
  assert.ok(first);
  const update = delivery(2);
  const other = generateKeyPairSync("ed25519");
  await assert.rejects(stage(folder, [other.publicKey], update, probe), /Untrusted/);
  await assert.rejects(stage(folder, keys, { ...update, description: { ...update.description, text: update.description.text.replace("0.2.0", "0.3.0") } }, probe), /Untrusted/);
  await assert.rejects(stage(folder, keys, { ...update, archive: Buffer.alloc(0) }, probe), /Untrusted/);
  await assert.rejects(stage(folder, keys, delivery(1), probe), /already used/);
  assert.equal(opened, 1);
  await assert.rejects(stage(folder, keys, update, async (file, slot) => {
    await probe(file, slot);
    throw Error("Failed launch");
  }), /Failed launch/);
  assert.equal(await chosen(folder), first);
  await stage(folder, keys, update, probe);
  assert.notEqual(await chosen(folder), first);
  await revert(folder);
  assert.equal(await chosen(folder), first);
  assert.equal(await readFile(join(first, "app"), "utf8"), "fixture 1");
  await assert.rejects(stage(folder, keys, update, probe), /already used/);
});

test("a description counts if one of our two keys signed it, for this kind of computer, in our form", () => {
  const usual = generateKeyPairSync("ed25519"), spare = generateKeyPairSync("ed25519"), other = generateKeyPairSync("ed25519");
  const keys = [usual.publicKey, spare.publicKey], archive = Buffer.from("a package"), text = describe("0.5.0", "darwin-arm64", archive);
  const read = (input: unknown, system = "darwin-arm64") => trusted(input, keys, system);
  for (const { privateKey } of [usual, spare]) assert.deepEqual(read(signed(text, privateKey)), { sequence: 5000, version: "0.5.0", size: 9, sha256: checksum(archive) });
  assert.throws(() => read(signed(text, other.privateKey)), /Untrusted/);
  assert.throws(() => read({ ...signed(text, usual.privateKey), text: `${text} ` }), /Untrusted/);
  for (const input of [null, {}, { text }, { text: 5, signature: "" }, "text"]) assert.throws(() => read(input), /Untrusted/);
  assert.throws(() => read(signed(text, usual.privateKey), "darwin-x64"), /something else/);
  const changed = (more: object) => signed(JSON.stringify({ ...(JSON.parse(text) as object), ...more }), usual.privateKey);
  assert.throws(() => read(changed({ format: "another" })), /something else/);
  for (const more of [{ size: 1e12 }, { size: 0 }, { sequence: 5001 }, { sha256: "../else" }, { sha256: 5 }]) assert.throws(() => read(changed(more)), /can't be read/);
  assert.throws(() => read(changed({ version: "<b>" })), /three numbers/);
});

test("a later version has a higher number, and no two have the same", () => {
  const versions = ["0.0.1", "0.1.0", "0.1.1", "0.5.0", "0.10.0", "0.10.999", "0.11.0", "1.0.0", "2.3.4"], numbers = versions.map(sequenceOf);
  assert.deepEqual(numbers.toSorted((a, b) => a - b), numbers);
  assert.equal(new Set(numbers).size, versions.length);
  for (const version of ["0.0.0", "1.0", "1.0.0.0", "01.0.0", "1.1000.0", "1.0.0-beta", "", "v1.0.0"]) assert.throws(() => sequenceOf(version), /three numbers/);
});

test("the app takes one or two keys, and only of the kind we use", () => {
  const spki = (key: KeyObject) => key.export({ format: "der", type: "spki" }).toString("base64"), one = () => spki(generateKeyPairSync("ed25519").publicKey);
  assert.equal(readKeys([one(), one()]).length, 2);
  for (const keys of [[], [one(), one(), one()], [spki(generateKeyPairSync("ec", { namedCurve: "P-256" }).publicKey)]]) assert.throws(() => readKeys(keys), /one or two keys/);
});
