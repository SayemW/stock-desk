import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { mkdtempSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test, type TestContext } from "node:test";
import { dataNow, fetchCompanies, isOut, outworn, putData, putDataBack, stamped } from "../scripts/data-release.ts";
import { MANIFESTS, readManifest, type Manifest } from "../src/shared/manifest.ts";

const sha = (text: string) => createHash("sha256").update(text).digest("hex");

/** A day's folder as the build writes it. */
function built(day: string, at: string, content = `${day} ${at}`) {
  const dir = mkdtempSync(join(tmpdir(), "data-release-"));
  const files = (["companies", "ratings"] as const).map((kind) => {
    const name = kind === "companies" ? "companies.sqlite.gz" : "ratings.json.gz", text = `${kind} ${content}`;
    writeFileSync(join(dir, name), text);
    return { kind, name, size: text.length, sha256: sha(text), rawSize: 9, rawSha256: sha("raw") };
  });
  const manifest: Manifest = { format: 1, day, built: at, counts: { symbols: 1, prices: 1, companies: 1 }, failed: [], files };
  return { dir, manifest };
}

/** GitHub's release, as far as `gh` is asked here. A command that begins with `cut` fails, and an upload of `spoilt` arrives changed. */
function github() {
  const files = new Map<string, string>(), did: string[] = [], state = { there: false, cut: "", spoilt: "" };
  /** What a reader finds at any moment: with --clobber a file goes before the new one comes. */
  const moments: (string | undefined)[][] = [];
  const see = () => { if (files.has("manifest.json") || moments.length) moments.push(MANIFESTS.map((name) => files.get(name))); };
  function upload(paths: string[], clobber: boolean) {
    for (const path of paths) {
      const name = path.split(/[\\/]/).at(-1)!;
      if (files.has(name)) assert.ok(clobber && (MANIFESTS as readonly string[]).includes(name), `${name} would change`);
      files.delete(name);
      see();
      files.set(name, readFileSync(path, "utf8") + (name.startsWith(state.spoilt || "-") ? "!" : ""));
      see();
    }
  }
  function download(rest: string[]): string {
    const [pattern, folder, output] = ["--pattern", "--dir", "--output"].map((flag) => (rest.includes(flag) ? rest[rest.indexOf(flag) + 1]! : "")) as [string, string, string];
    if (output === "-") return files.get(pattern)!;
    if (output) writeFileSync(output, files.get(pattern)!);
    else {
      mkdirSync(folder, { recursive: true });
      for (const [name, text] of files) if (name.startsWith(pattern.replace("*.json", ""))) writeFileSync(join(folder, name), text);
    }
    return "";
  }
  const ask = (...[, what, , ...rest]: string[]): string => {
    if (what === "list") return JSON.stringify([{ tagName: "data-2026-12-22" }, ...(state.there ? [{ tagName: "data" }] : [])]);
    if (what === "view") return JSON.stringify({ assets: [...files].map(([name, text]) => ({ name, size: text.length, digest: `sha256:${sha(text)}` })) });
    const paths = rest.filter((one) => /\.(gz|json)$/.test(one)), names = paths.map((path) => path.split(/[\\/]/).at(-1)!);
    const said = [what, ...(what === "create" ? rest.filter((one) => /^--(latest|prerelease)/.test(one)) : names)].join(" ");
    did.push(said);
    if (state.cut && said.startsWith(state.cut)) throw new Error("cut off");
    if (what === "create") state.there = true;
    if (what === "upload") upload(paths, rest.includes("--clobber"));
    if (what === "delete-asset") files.delete(names[0]!);
    return what === "download" ? download(rest) : "";
  };
  const manifest = (name: string = MANIFESTS[0]) => readManifest(JSON.parse(files.get(name)!))!;
  return { files, did, state, moments, ask, manifest };
}
const quiet = (t: TestContext) => t.mock.method(console, "log", () => {});
const evening = (n: number) => built(`2026-12-${String(n).padStart(2, "0")}`, `2026-12-${String(n + 1).padStart(2, "0")}T00:48:18.250Z`);

test("a day's files get names of their own, and the manifests come last, one after the other", (t) => {
  quiet(t);
  const { files, did, ask, manifest } = github(), { dir, manifest: made } = evening(23);
  putData(dir, made, ask);
  const [companies, ratings] = ["companies-2026-12-23-20261224004818.sqlite.gz", "ratings-2026-12-23-20261224004818.json.gz"];
  assert.deepEqual(did.slice(0, 4), ["create --prerelease --latest=false", `upload ${companies} ${ratings} manifest-2026-12-23-20261224004818.json`, "upload manifest-spare.json", "upload manifest.json"]);
  for (const name of MANIFESTS) assert.deepEqual(manifest(name).files.map((f) => f.name), [companies, ratings]);
  for (const file of manifest().files) assert.equal(sha(files.get(file.name)!), file.sha256, "each is what the manifest says");
});

test("there's a whole manifest at every moment, and a day built twice changes nothing that is up", (t) => {
  quiet(t);
  const { files, moments, ask, manifest } = github(), first = evening(23), again = built("2026-12-23", "2026-12-24T05:00:00.000Z");
  putData(first.dir, first.manifest, ask);
  const before = new Map(files);
  putData(again.dir, again.manifest, ask);
  assert.equal(manifest().built, again.manifest.built);
  assert.ok(moments.length > 4);
  for (const moment of moments) assert.ok(moment.some((text) => text && readManifest(JSON.parse(text))));
  for (const [name, text] of before) if (!(MANIFESTS as readonly string[]).includes(name)) assert.equal(files.get(name), text, name);
});

test("one that was cut off leaves what is in use, and goes on from there", (t) => {
  quiet(t);
  for (const cut of ["upload companies", "upload manifest-spare", "upload manifest.json"]) {
    const { state, ask, manifest } = github(), first = evening(22), next = evening(23);
    putData(first.dir, first.manifest, ask);
    state.cut = cut;
    assert.throws(() => putData(next.dir, next.manifest, ask), /cut off/);
    assert.equal(manifest().day, "2026-12-22", cut);
    assert.ok(isOut("2026-12-22", ask) && !isOut("2026-12-23", ask), `the next start makes it: ${cut}`);
    state.cut = "";
    putData(next.dir, next.manifest, ask);
    assert.deepEqual(MANIFESTS.map((name) => manifest(name).day), ["2026-12-23", "2026-12-23"], cut);
  }
});

test("files that don't arrive as they were sent never come into use", (t) => {
  quiet(t);
  const { files, state, ask, manifest } = github(), first = evening(22), next = evening(23);
  putData(first.dir, first.manifest, ask);
  state.spoilt = "ratings-2026-12-23";
  assert.throws(() => putData(next.dir, next.manifest, ask), /Didn't arrive whole: ratings-2026-12-23/);
  assert.equal(manifest().day, "2026-12-22");
  // As after an upload that was cut off half way: the next try takes that one away first.
  state.spoilt = "";
  putData(next.dir, next.manifest, ask);
  assert.equal(manifest().day, "2026-12-23");
  const [ratings] = manifest().files.filter((f) => f.kind === "ratings");
  files.set(ratings!.name, "half");
  assert.throws(() => putData(next.dir, next.manifest, ask), /in use and isn't what it should be/, "but none that somebody may be reading");
});

test("the newest seven builds stay, with every file that a kept manifest names, and nothing of another kind goes", (t) => {
  const said = quiet(t), { files, did, ask } = github();
  files.set("read-me.json", "{}");
  for (let day = 1; day <= 9; day++) {
    const { dir, manifest } = evening(day);
    putData(dir, manifest, ask);
  }
  const days = (kind: string) => [...files.keys()].filter((name) => name.startsWith(`${kind}-2`)).map((name) => name.slice(kind.length + 1, kind.length + 11));
  for (const kind of ["companies", "ratings", "manifest"]) assert.deepEqual(days(kind).sort(), [3, 4, 5, 6, 7, 8, 9].map((n) => `2026-12-0${n}`), kind);
  assert.ok(files.has("read-me.json") && did.includes("delete-asset companies-2026-12-01-20261202004818.sqlite.gz"));
  // A day taken back: a new manifest that names the files of an old one.
  const old = stamped(evening(1).manifest), back = { ...old, built: "2026-12-11T00:00:00.000Z" };
  const all = new Map([["manifest-2026-12-01-20261211000000.json", back], ...[4, 5, 6, 7, 8, 9].map((n) => [`manifest-${n}`, stamped(evening(n).manifest)] as const)]);
  assert.deepEqual(outworn([...old.files.map((f) => f.name), "companies-2026-12-02-20261203004818.sqlite.gz"], all, back), ["companies-2026-12-02-20261203004818.sqlite.gz"]);
  // One that can't be read might name anything.
  files.set("manifest-2026-11-01-20261102000000.json", "{}");
  const next = evening(10), count = files.size;
  putData(next.dir, next.manifest, ask);
  assert.equal(files.size, count + 3);
  assert.match(String(said.mock.calls.at(-1)!.arguments[0]), /^::warning::.*can't be read/);
});

test("a day is taken back by an older build, which counts as built now, and again by one before that", (t) => {
  quiet(t);
  const { files, state, ask, manifest } = github(), at = new Date("2026-12-24T09:00:00Z");
  assert.throws(() => putDataBack(null, ask), /No day is out/);
  const [first, second, third] = [21, 22, 23].map((n) => evening(n)) as [ReturnType<typeof evening>, ReturnType<typeof evening>, ReturnType<typeof evening>];
  putData(first.dir, first.manifest, ask);
  assert.throws(() => putDataBack(null, ask), /no build before/);
  for (const { dir, manifest: made } of [second, third]) putData(dir, made, ask);
  putDataBack(null, ask, at);
  for (const name of MANIFESTS) assert.deepEqual([manifest(name).day, manifest(name).built], ["2026-12-22", at.toISOString()]);
  assert.equal(dataNow(ask)!.day, "2026-12-22");
  assert.ok(isOut("2026-12-23", ask) && !isOut("2026-12-24", ask), "it isn't made anew by itself");
  putDataBack(null, ask, new Date("2026-12-24T09:05:00Z"));
  assert.equal(manifest().day, "2026-12-21");
  assert.throws(() => putDataBack("2026-12-20", ask), /No build of 2026-12-20/);
  const mended = built("2026-12-23", "2026-12-24T12:00:00.000Z");
  putData(mended.dir, mended.manifest, ask);
  assert.equal(manifest().day, "2026-12-23");
  putDataBack("2026-12-21", ask, new Date("2026-12-24T12:05:00Z"));
  assert.equal(manifest().day, "2026-12-21");
  files.delete(stamped(first.manifest).files[0]!.name);
  const next = evening(24);
  putData(next.dir, next.manifest, ask);
  assert.throws(() => putDataBack("2026-12-21", ask), /Not there any more/);
  state.cut = "upload manifest-spare";
  assert.throws(() => putDataBack(null, ask), /cut off/);
  assert.equal(manifest().day, "2026-12-24", "the one in use stays");
});

test("whoever needs the companies gets the newest day's, whole", (t) => {
  quiet(t);
  const { files, ask } = github(), { dir, manifest } = evening(23), to = join(dir, "day");
  assert.throws(() => fetchCompanies(to, ask), /No day is out/);
  putData(dir, manifest, ask);
  fetchCompanies(to, ask);
  assert.equal(readFileSync(join(to, "companies.sqlite.gz"), "utf8"), "companies 2026-12-23 2026-12-24T00:48:18.250Z");
  files.set(stamped(manifest).files[0]!.name, "other");
  assert.throws(() => fetchCompanies(to, ask), /didn't arrive whole/);
});
