import assert from "node:assert/strict";
import { generateKeyPairSync, sign } from "node:crypto";
import { mkdir, mkdtemp, readdir, readFile, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { basename, dirname, join } from "node:path";
import { test } from "node:test";
import { own, source as built } from "../desktop/built.ts";
import { describe, orderOf, systemOf } from "../desktop/description.ts";
import { BUSY, comesUp, openNewest, program, type Start } from "../desktop/launch.ts";
import { readSource, takeUpdate } from "../desktop/updates.ts";
import { chosen, highest } from "../desktop/versions.ts";

const pair = () => { const { publicKey, privateKey: secret } = generateKeyPairSync("ed25519"); return { open: publicKey.export({ format: "der", type: "spki" }).toString("base64"), secret }; };
const usual = pair(), spareKey = pair(), privateKey = usual.secret;
const source = { generation: 1, first: usual.open, spare: spareKey.open, feed: "https://updates.test/desk/" };
const fresh = () => mkdtemp(join(tmpdir(), "stock-desk-updates-"));

/** What the address answers: version 0.N.0, by a description that `by` signs and an archive that may be another. */
function answers(number: number, { by = privateKey, text = (right: string) => right, archive = Buffer.from(`version ${number}`), generation = 1 } = {}) {
  const asked: string[] = [], right = describe(`0.${number}.0`, generation, systemOf(), Buffer.from(`version ${number}`));
  const description = { text: text(right), signature: sign(null, Buffer.from(right), by).toString("base64") };
  const ask = (async (url: URL) => {
    asked.push(url.href);
    return url.href.endsWith(".json") ? Response.json(description) : new Response(archive);
  }) as unknown as typeof fetch;
  return { ask, asked };
}
/** The installed one's number: 0.1.0. */
const OWN = orderOf("0.1.0", 1);
const fine = { check: async () => {} };

test("an update is taken once, and the newest two are kept", async () => {
  const folder = await fresh();
  const first = answers(2);
  assert.equal(await takeUpdate({ folder, own: OWN }, source, first.ask, fine), "0.2.0");
  assert.deepEqual(first.asked, [`https://updates.test/desk/apps-1/${systemOf()}.json`, `https://updates.test/desk/app-v0.2.0/Stock-Desk-${systemOf()}.zip`]);
  const again = answers(2);
  assert.equal(await takeUpdate({ folder, own: OWN }, source, again.ask, fine), null);
  assert.equal(again.asked.length, 1, "nothing is downloaded that is there");
  await takeUpdate({ folder, own: OWN }, source, answers(3).ask, fine);
  await takeUpdate({ folder, own: OWN }, source, answers(4).ask, fine);
  assert.equal((await readdir(folder)).filter((name) => name.startsWith("version-")).length, 2);
  assert.equal(await takeUpdate({ folder: await fresh(), own: orderOf("0.5.0", 1) }, source, answers(4).ask, fine), null, "older than the installed one");
});

test("what isn't signed for this number, isn't whole or doesn't start is never chosen", async () => {
  const folder = await fresh(), take = (from: ReturnType<typeof answers>) => takeUpdate({ folder, own: OWN }, source, from.ask, fine);
  for (const from of [answers(2, { by: generateKeyPairSync("ed25519").privateKey }), answers(2, { text: (right) => right.replace("0.2.0", "0.9.0") })]) {
    await assert.rejects(take(from), /Untrusted/);
    assert.equal(from.asked.length, 1, "nothing is downloaded on the word of a stranger");
  }
  await assert.rejects(take(answers(2, { archive: Buffer.from("version 2 and more") })), /larger/);
  await assert.rejects(take(answers(2, { archive: Buffer.from("vers") })), /whole/);
  await assert.rejects(take(answers(2, { archive: Buffer.from("version 3") })), /Untrusted/, "of the right size");
  const broken = { check: async () => { throw new Error("didn't start"); } };
  const full = answers(2);
  for (let i = 0; i < 3; i++) await assert.rejects(takeUpdate({ folder, own: OWN }, source, full.ask, { room: async () => false }), { why: "no room" });
  assert.ok(!full.asked.some((url) => url.endsWith(".zip")), "a full disk costs no download, and doesn't count as a try");
  for (let i = 0; i < 2; i++) await assert.rejects(takeUpdate({ folder, own: OWN }, source, answers(2).ask, broken), /didn't start/);
  const third = answers(2);
  await assert.rejects(takeUpdate({ folder, own: OWN }, source, third.ask, fine), { why: "refused" }, "after two tries it's left alone");
  assert.equal(third.asked.length, 1);
  assert.equal(await chosen(folder), null);
  assert.equal(await highest(folder), 0);
  assert.equal(await takeUpdate({ folder, own: OWN }, source, answers(3).ask, fine), "0.3.0", "the next one is a new chance");
  assert.equal(await takeUpdate({ folder, own: OWN }, source, (async () => new Response("", { status: 404 })) as typeof fetch, fine), null, "nothing published");
});

test("updates come over https from one folder, or not at all", () => {
  assert.deepEqual([built, own], [null, 0], "nothing is put in unless the build is told to");
  assert.equal(readSource(null), null);
  for (const feed of ["http://updates.test/desk/", "https://updates.test/desk", "file:///desk/"]) assert.throws(() => readSource({ ...source, feed }), /https/);
  assert.deepEqual(readSource({ ...source, feed: "http://127.0.0.1:80/" })?.first, source.first, "the trial on one computer");
  assert.throws(() => readSource({ ...source, spare: source.first }), /of its own/);
});

test("one that can't be opened for now isn't given up, and the one before opens", async () => {
  const folder = await fresh();
  await takeUpdate({ folder, own: OWN }, source, answers(2).ask, fine);
  const second = await chosen(folder);
  assert.equal(await openNewest(folder, OWN, async () => "not now"), "itself");
  await takeUpdate({ folder, own: OWN, running: basename(second!) }, source, answers(3).ask, fine);
  const third = await chosen(folder);
  assert.equal(await openNewest(folder, OWN, async (slot) => (slot === third ? "not now" : "up")), "opened");
  assert.equal(await chosen(folder), third);
});

test("the newest version opens; one that doesn't come up makes way for the one before, for good", async () => {
  const folder = await fresh(), started: string[] = [];
  const start = (how: Start) => async (slot: string) => { started.push(slot); return how; };
  assert.equal(await openNewest(folder, OWN, start("up")), "itself");
  await takeUpdate({ folder, own: OWN }, source, answers(2).ask, fine);
  const second = await chosen(folder);
  await takeUpdate({ folder, own: OWN }, source, answers(3).ask, fine);
  const third = await chosen(folder);
  assert.equal(await openNewest(folder, OWN, start("up")), "opened");
  assert.equal(await openNewest(folder, OWN, async (slot) => { started.push(slot); return slot === second ? "up" : "failed"; }), "went back");
  assert.equal(await openNewest(folder, OWN, start("up")), "opened");
  assert.deepEqual(started, [third, third, second, second]);
  assert.equal(await takeUpdate({ folder, own: OWN }, source, answers(3).ask, fine), null, "isn't fetched again");
  assert.equal(await openNewest(folder, OWN, start("failed")), "went back");
  assert.equal(await openNewest(folder, OWN, start("up")), "itself");
  await takeUpdate({ folder, own: OWN }, source, answers(4).ask, fine);
  assert.equal(await openNewest(folder, orderOf("0.4.0", 1), start("up")), "itself", "installed by hand since");
});

test("a version has come up once it says so, not when it only runs", { skip: process.platform === "win32" }, async () => {
  const slot = await fresh(), file = program(slot);
  const says = async (script: string) => {
    await mkdir(dirname(file), { recursive: true });
    await writeFile(file, `#!/bin/sh\n${script}\n`, { mode: 0o755 });
    return comesUp(slot, [], false, 500, 300);
  };
  assert.equal(await says('touch "$STOCK_DESK_READY"; sleep 1'), "up");
  assert.equal(await says("exit 0"), "failed");
  assert.equal(await says(`exit ${BUSY}`), "busy");
  assert.equal(await comesUp(await fresh(), [], false, 500), "failed", "it isn't there");
  // One that hangs and doesn't listen has to be gone before another can have the window.
  assert.equal(await says(`echo $$ > "${join(slot, "pid")}"; trap "" TERM; while :; do sleep 0.1; done`), "failed");
  const pid = Number(await readFile(join(slot, "pid"), "utf8"));
  assert.throws(() => process.kill(pid, 0), { code: "ESRCH" });
});

test("where another start has the window already, the new version stays", async () => {
  const folder = await fresh();
  await takeUpdate({ folder, own: OWN }, source, answers(2).ask, fine);
  const second = await chosen(folder);
  assert.equal(await openNewest(folder, OWN, async () => "busy"), "opened");
  assert.equal(await chosen(folder), second);
});

test("with a damaged list of versions the installed one opens, and takes updates again", async () => {
  for (const damaged of ["", "{", "null", '{"high":3,"current":"../else","previous":null}']) {
    const folder = await fresh();
    await writeFile(join(folder, "active.json"), damaged);
    assert.equal(await openNewest(folder, OWN, async () => "up"), "itself");
    assert.equal(await takeUpdate({ folder, own: OWN }, source, answers(2).ask, fine), "0.2.0");
  }
});

test("an app left open over two updates keeps the version it runs from, and that's the one to go back to", async () => {
  const folder = await fresh();
  await takeUpdate({ folder, own: OWN, running: null }, source, answers(2).ask, fine);
  const second = await chosen(folder), running = basename(second!);
  for (const n of [3, 4]) await takeUpdate({ folder, own: OWN, running }, source, answers(n).ask, fine);
  assert.deepEqual((await readdir(folder)).filter((name) => name.startsWith("version-")).length, 2);
  const start = async (slot: string): Promise<Start> => (slot === second ? "up" : "failed");
  assert.equal(await openNewest(folder, OWN, start), "went back");
  assert.equal(await chosen(folder), second);
});

test("the spare's version leads on to new keys, past any number the first key gave, also after months", async () => {
  const next = pair(), folder = await fresh(), own = orderOf("0.1.0", 1), after = { ...source, generation: 2, first: next.open, spare: pair().open };
  const forged = answers(999);
  assert.equal(await takeUpdate({ folder, own }, source, forged.ask, fine), "0.999.0", "by whoever has the first key");
  const rescue = answers(2, { by: spareKey.secret, generation: 2 });
  assert.equal(await takeUpdate({ folder, own }, source, rescue.ask, fine), "0.2.0");
  // From here on 0.2.0 runs, with the keys that were put into it, and looks elsewhere.
  for (const by of [usual.secret, spareKey.secret]) await assert.rejects(takeUpdate({ folder, own }, after, answers(3, { by }).ask, fine), /Untrusted/);
  const third = answers(3, { by: next.secret, generation: 2 });
  assert.equal(await takeUpdate({ folder, own }, after, third.ask, fine), "0.3.0");
  assert.match(third.asked[0], /\/apps-2\//);
});
