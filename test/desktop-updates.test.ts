import assert from "node:assert/strict";
import { generateKeyPairSync, sign } from "node:crypto";
import { mkdir, mkdtemp, readdir, readFile, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { basename, dirname, join } from "node:path";
import { test } from "node:test";
import { own, source as built } from "../desktop/built.ts";
import { BUSY, comesUp, openNewest, program, type Start } from "../desktop/launch.ts";
import { readSource, takeUpdate } from "../desktop/updates.ts";
import { chosen, highest, signedDescription } from "../desktop/versions.ts";

const { publicKey, privateKey } = generateKeyPairSync("ed25519");
const source = { key: publicKey.export({ format: "der", type: "spki" }).toString("base64"), feed: "https://updates.test/desk/" };
const fresh = () => mkdtemp(join(tmpdir(), "stock-desk-updates-"));

/** What the address answers: a description and its archive, changed by `more`. */
function answers(sequence: number, more: Record<string, unknown> = {}) {
  const archive = Buffer.from(`version ${sequence}`), asked: string[] = [];
  const offer = { sequence, version: `0.${sequence}.0`, file: `v${sequence}.zip`, size: archive.length, signature: sign(null, signedDescription(sequence, archive), privateKey).toString("base64"), ...more };
  const ask = (async (url: URL) => {
    asked.push(url.href);
    return url.href.endsWith(".json") ? Response.json(offer) : new Response(archive);
  }) as unknown as typeof fetch;
  return { ask, asked };
}
const fine = { check: async () => {} };

test("an update is taken once, and the newest two are kept", async () => {
  const folder = await fresh();
  const first = answers(2);
  assert.equal(await takeUpdate({ folder, own: 1 }, source, first.ask, fine), "0.2.0");
  assert.deepEqual(first.asked, [`https://updates.test/desk/${process.platform}-${process.arch}.json`, "https://updates.test/desk/v2.zip"]);
  const again = answers(2);
  assert.equal(await takeUpdate({ folder, own: 1 }, source, again.ask, fine), null);
  assert.equal(again.asked.length, 1, "nothing is downloaded that is there");
  await takeUpdate({ folder, own: 1 }, source, answers(3).ask, fine);
  await takeUpdate({ folder, own: 1 }, source, answers(4).ask, fine);
  assert.equal((await readdir(folder)).filter((name) => name.startsWith("version-")).length, 2);
  assert.equal(await takeUpdate({ folder: await fresh(), own: 5 }, source, answers(4).ask, fine), null, "older than the installed one");
});

test("what isn't signed for this number, isn't whole or doesn't start is never chosen", async () => {
  const folder = await fresh(), other = generateKeyPairSync("ed25519");
  const wrong = { signature: sign(null, signedDescription(2, Buffer.from("version 2")), other.privateKey).toString("base64") };
  await assert.rejects(takeUpdate({ folder, own: 1 }, source, answers(2, wrong).ask, fine), /Untrusted/);
  await assert.rejects(takeUpdate({ folder, own: 1 }, source, answers(2, { sequence: 9 }).ask, fine), /Untrusted/);
  await assert.rejects(takeUpdate({ folder, own: 1 }, source, answers(2, { size: 4 }).ask, fine), /larger/);
  await assert.rejects(takeUpdate({ folder, own: 1 }, source, answers(2, { size: 400 }).ask, fine), /whole/);
  for (const more of [{ size: 1e12 }, { file: "../v2.zip" }, { file: "https://else.test/v2.zip" }, { sequence: "2" }, { version: "<b>" }]) {
    await assert.rejects(takeUpdate({ folder, own: 1 }, source, answers(2, more).ask, fine), /can't be read/);
  }
  const broken = { check: async () => { throw new Error("didn't start"); } };
  const full = answers(2);
  for (let i = 0; i < 3; i++) await assert.rejects(takeUpdate({ folder, own: 1 }, source, full.ask, { room: async () => false }), { why: "no room" });
  assert.ok(!full.asked.some((url) => url.endsWith(".zip")), "a full disk costs no download, and doesn't count as a try");
  for (let i = 0; i < 2; i++) await assert.rejects(takeUpdate({ folder, own: 1 }, source, answers(2).ask, broken), /didn't start/);
  const third = answers(2);
  await assert.rejects(takeUpdate({ folder, own: 1 }, source, third.ask, fine), { why: "refused" }, "after two tries it's left alone");
  assert.equal(third.asked.length, 1);
  assert.equal(await chosen(folder), null);
  assert.equal(await highest(folder), 0);
  assert.equal(await takeUpdate({ folder, own: 1 }, source, answers(3).ask, fine), "0.3.0", "the next one is a new chance");
  assert.equal(await takeUpdate({ folder, own: 1 }, source, (async () => new Response("", { status: 404 })) as typeof fetch, fine), null, "nothing published");
});

test("updates come over https from one folder, or not at all", () => {
  assert.deepEqual([built, own], [null, 0], "nothing is put in unless the build is told to");
  assert.equal(readSource(null), null);
  for (const feed of ["http://updates.test/desk/", "https://updates.test/desk", "file:///desk/"]) assert.throws(() => readSource({ ...source, feed }), /https/);
  assert.equal(readSource({ ...source, feed: "http://127.0.0.1:80/" })?.key, source.key, "the trial on one computer");
});

test("one that can't be opened for now isn't given up, and the one before opens", async () => {
  const folder = await fresh();
  await takeUpdate({ folder, own: 1 }, source, answers(2).ask, fine);
  const second = await chosen(folder);
  assert.equal(await openNewest(folder, 1, async () => "not now"), "itself");
  await takeUpdate({ folder, own: 1, running: basename(second!) }, source, answers(3).ask, fine);
  const third = await chosen(folder);
  assert.equal(await openNewest(folder, 1, async (slot) => (slot === third ? "not now" : "up")), "opened");
  assert.equal(await chosen(folder), third);
});

test("the newest version opens; one that doesn't come up makes way for the one before, for good", async () => {
  const folder = await fresh(), started: string[] = [];
  const start = (how: Start) => async (slot: string) => { started.push(slot); return how; };
  assert.equal(await openNewest(folder, 1, start("up")), "itself");
  await takeUpdate({ folder, own: 1 }, source, answers(2).ask, fine);
  const second = await chosen(folder);
  await takeUpdate({ folder, own: 1 }, source, answers(3).ask, fine);
  const third = await chosen(folder);
  assert.equal(await openNewest(folder, 1, start("up")), "opened");
  assert.equal(await openNewest(folder, 1, async (slot) => { started.push(slot); return slot === second ? "up" : "failed"; }), "went back");
  assert.equal(await openNewest(folder, 1, start("up")), "opened");
  assert.deepEqual(started, [third, third, second, second]);
  assert.equal(await takeUpdate({ folder, own: 1 }, source, answers(3).ask, fine), null, "isn't fetched again");
  assert.equal(await openNewest(folder, 1, start("failed")), "went back");
  assert.equal(await openNewest(folder, 1, start("up")), "itself");
  await takeUpdate({ folder, own: 1 }, source, answers(4).ask, fine);
  assert.equal(await openNewest(folder, 4, start("up")), "itself", "installed by hand since");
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
  await takeUpdate({ folder, own: 1 }, source, answers(2).ask, fine);
  const second = await chosen(folder);
  assert.equal(await openNewest(folder, 1, async () => "busy"), "opened");
  assert.equal(await chosen(folder), second);
});

test("with a damaged list of versions the installed one opens, and takes updates again", async () => {
  for (const damaged of ["", "{", "null", '{"high":3,"current":"../else","previous":null}']) {
    const folder = await fresh();
    await writeFile(join(folder, "active.json"), damaged);
    assert.equal(await openNewest(folder, 1, async () => "up"), "itself");
    assert.equal(await takeUpdate({ folder, own: 1 }, source, answers(2).ask, fine), "0.2.0");
  }
});

test("an app left open over two updates keeps the version it runs from, and that's the one to go back to", async () => {
  const folder = await fresh();
  await takeUpdate({ folder, own: 1, running: null }, source, answers(2).ask, fine);
  const second = await chosen(folder), running = basename(second!);
  for (const n of [3, 4]) await takeUpdate({ folder, own: 1, running }, source, answers(n).ask, fine);
  assert.deepEqual((await readdir(folder)).filter((name) => name.startsWith("version-")).length, 2);
  const start = async (slot: string): Promise<Start> => (slot === second ? "up" : "failed");
  assert.equal(await openNewest(folder, 1, start), "went back");
  assert.equal(await chosen(folder), second);
});
