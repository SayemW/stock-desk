import assert from "node:assert/strict";
import { generateKeyPairSync, sign, type KeyObject } from "node:crypto";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { checksum, describe, orderOf, readTrust, systemOf, trusted } from "../desktop/description.ts";
import { chosen, revert, stage } from "../desktop/versions.ts";

const signed = (text: string, key: KeyObject) => ({ text, signature: sign(null, Buffer.from(text), key).toString("base64") });

test("a corrupt, replayed or unstartable update leaves the working app selected", async t => {
  const folder = await mkdtemp(join(tmpdir(), "versions-"));
  t.after(() => rm(folder, { recursive: true, force: true }));
  const { publicKey, privateKey } = generateKeyPairSync("ed25519"), other = generateKeyPairSync("ed25519"), trust = { generation: 1, first: publicKey, spare: other.publicKey };
  const delivery = (number: number) => {
    const archive = Buffer.from("fixture " + number);
    return { archive, description: signed(describe(`0.${number}.0`, 1, systemOf(), archive), privateKey) };
  };
  let opened = 0;
  const probe = async (file: string, slot: string) => {
    opened++;
    await writeFile(join(slot, "app"), await readFile(file));
  };
  assert.equal(await chosen(folder), null);
  await stage(folder, trust, delivery(1), probe);
  const first = await chosen(folder);
  assert.ok(first);
  const update = delivery(2);
  await assert.rejects(stage(folder, { ...trust, first: other.publicKey }, update, probe), /Untrusted/);
  await assert.rejects(stage(folder, trust, { ...update, description: { ...update.description, text: update.description.text.replace("0.2.0", "0.3.0") } }, probe), /Untrusted/);
  await assert.rejects(stage(folder, trust, { ...update, archive: Buffer.alloc(0) }, probe), /Untrusted/);
  await assert.rejects(stage(folder, trust, delivery(1), probe), /already used/);
  assert.equal(opened, 1);
  await assert.rejects(stage(folder, trust, update, async (file, slot) => {
    await probe(file, slot);
    throw Error("Failed launch");
  }), /Failed launch/);
  assert.equal(await chosen(folder), first);
  await stage(folder, trust, update, probe);
  assert.notEqual(await chosen(folder), first);
  await revert(folder);
  assert.equal(await chosen(folder), first);
  assert.equal(await readFile(join(first, "app"), "utf8"), "fixture 1");
  await assert.rejects(stage(folder, trust, update, probe), /already used/);
});

const made = () => generateKeyPairSync("ed25519");

test("a description counts if our key signed it, for this kind of computer, in our form", () => {
  const usual = made(), trust = { generation: 1, first: usual.publicKey, spare: made().publicKey }, archive = Buffer.from("a package"), text = describe("0.5.0", 1, "darwin-arm64", archive);
  const read = (input: unknown, system = "darwin-arm64") => trusted(input, trust, system);
  assert.deepEqual(read(signed(text, usual.privateKey)), { generation: 1, order: 1_000_005_000, version: "0.5.0", size: 9, sha256: checksum(archive) });
  assert.throws(() => read(signed(text, made().privateKey)), /Untrusted/);
  assert.throws(() => read({ ...signed(text, usual.privateKey), text: `${text} ` }), /Untrusted/);
  for (const input of [null, {}, { text }, { text: 5, signature: "" }, "text"]) assert.throws(() => read(input), /Untrusted/);
  assert.throws(() => read(signed(text, usual.privateKey), "darwin-x64"), /something else/);
  const [line, content] = text.split("\n"), changed = (more: object, first = line) => signed(`${first}\n${JSON.stringify({ ...(JSON.parse(content) as object), ...more })}`, usual.privateKey);
  assert.throws(() => read(changed({}, "stock-desk update 2")), /something else/);
  assert.throws(() => read(signed(content, usual.privateKey)), /something else/);
  for (const more of [{ size: 1e12 }, { size: 0 }, { sha256: "../else" }, { sha256: 5 }]) assert.throws(() => read(changed(more)), /can't be read/);
  assert.throws(() => read(changed({ version: "<b>" })), /three numbers/);
});

test("the first key signs for its own generation and the spare for the next, and neither for another", () => {
  const first = made(), spare = made(), trust = { generation: 4, first: first.publicKey, spare: spare.publicKey };
  const read = (generation: number, by: typeof first) => trusted(signed(describe("0.1.0", generation, "win32-x64", Buffer.from("a")), by.privateKey), trust, "win32-x64").order;
  assert.ok(read(5, spare) > orderOf("999.999.999", 4), "the highest number the first key can give is no way past the spare");
  assert.ok(read(4, first));
  for (const [generation, by] of [[3, first], [5, first], [3, spare], [4, spare], [6, spare]] as const) assert.throws(() => read(generation, by), /Untrusted/);
});

test("a later version has a higher number, and no two have the same", () => {
  const versions = ["0.0.1", "0.1.0", "0.1.1", "0.5.0", "0.10.0", "0.10.999", "0.11.0", "1.0.0", "2.3.4"], numbers = [1, 2, 999].flatMap((generation) => versions.map((version) => orderOf(version, generation)));
  assert.deepEqual(numbers.toSorted((a, b) => a - b), numbers);
  assert.equal(new Set(numbers).size, numbers.length);
  assert.ok(numbers.every(Number.isSafeInteger));
  for (const version of ["0.0.0", "1.0", "1.0.0.0", "01.0.0", "1.1000.0", "1.0.0-beta", "", "v1.0.0"]) assert.throws(() => orderOf(version, 1), /three numbers/);
  for (const generation of [0, -1, 1.5, 1000, NaN, "1" as unknown as number]) assert.throws(() => orderOf("0.1.0", generation), /generation/);
});

test("the app takes two different keys, and only of the kind we use", () => {
  const spki = (key: KeyObject) => key.export({ format: "der", type: "spki" }).toString("base64"), first = spki(made().publicKey), spare = spki(made().publicKey);
  assert.equal(readTrust({ generation: 1, first, spare }).generation, 1);
  assert.throws(() => readTrust({ generation: 1, first, spare: first }), /of its own/);
  assert.throws(() => readTrust({ generation: 1, first, spare: spki(generateKeyPairSync("ec", { namedCurve: "P-256" }).publicKey) }), /of our kind/);
  assert.throws(() => readTrust({ generation: 0, first, spare }), /generation/);
});
