import assert from "node:assert/strict";
import { generateKeyPairSync } from "node:crypto";
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { checksum, newestOf, packageOf, readTrust, trusted } from "../desktop/description.ts";
import { makeKeys } from "../scripts/app-keys.ts";
import { putBack, putOut } from "../scripts/app-publish.ts";
import { appsOf, checkSigned, newsOf, readKey, seal, signedOf, signTexts, sourceNow, systems, tagOf, versionNow, writeTexts, zipOf, type ReleaseSource } from "../scripts/app-release.ts";
import { about, checkSums, GUARDED, unread } from "../scripts/app-show.ts";
import { newestDay, surplus } from "../scripts/daily-releases.ts";

const FEED = "https://updates.test/", SHA = "0123abc";
const pair = () => generateKeyPairSync("ed25519");
const text = (key: ReturnType<typeof pair>, half: "publicKey" | "privateKey") => half === "publicKey"
  ? key.publicKey.export({ format: "der", type: "spki" }).toString("base64") : key.privateKey.export({ format: "der", type: "pkcs8" }).toString("base64");
const own = pair(), spare = pair(), source: ReleaseSource = { generation: 1, first: text(own, "publicKey"), spare: text(spare, "publicKey"), feed: FEED }, APPS = appsOf(1);

/** The packages of a version, described and signed as the workflow does it. */
function made(version: string, by = own, from = source) {
  const base = mkdtempSync(join(tmpdir(), "stock-desk-release-")), [packages, signed] = ["packages", "signed"].map((name) => join(base, name));
  for (const folder of [packages, signed]) mkdirSync(folder);
  for (const system of systems) writeFileSync(join(packages, zipOf(system)), `${system} ${version}`);
  const texts = writeTexts(version, from.generation, packages, base), done = signTexts(texts, seal(texts), version, readKey(text(by, "privateKey"), from));
  done.forEach((one, i) => writeFileSync(join(signed, signedOf(systems[i])), JSON.stringify(one)));
  return { base, packages, signed, texts, version, news: "News.", commit: SHA };
}

/** GitHub's releases, as far as `gh` is asked here; `spoil` changes what arrives. */
function github(spoil = (content: string) => content) {
  const releases = new Map<string, { isDraft: boolean; flags: string[]; files: Map<string, string> }>(), did: string[] = [];
  const put = (tag: string, files: string[]) => { for (const file of files) releases.get(tag)!.files.set(file.split(/[\\/]/).at(-1)!, spoil(readFileSync(file, "utf8"))); };
  const ask = (...[, what, tag, ...rest]: string[]): string => {
    const files = rest.filter((one) => /\.(zip|json)$/.test(one));
    if (what === "list") return JSON.stringify([...releases].map(([tagName, { isDraft }]) => ({ tagName, isDraft })));
    if (what === "view") return JSON.stringify({ assets: [...releases.get(tag)!.files].map(([name, content]) => ({ name, size: content.length, digest: `sha256:${checksum(Buffer.from(content))}` })) });
    did.push(`${what} ${tag}`);
    if (what === "create") releases.set(tag, { isDraft: rest.includes("--draft"), flags: rest, files: new Map() });
    if (what === "create" || what === "upload") put(tag, files);
    if (what === "edit") releases.get(tag)!.isDraft = !rest.includes("--draft=false");
    if (what === "download") for (const name of files) writeFileSync(join(rest[1], name), releases.get(tag)!.files.get(name)!);
    return "";
  };
  return { releases, did, ask };
}

test("a version goes out whole, and what the apps read is changed last", () => {
  const { releases, did, ask } = github(), first = made("0.2.0");
  putOut(first, ask, source);
  assert.deepEqual(did, ["create app-v0.2.0", "edit app-v0.2.0", "create apps-1", "upload apps-1"]);
  for (const system of systems) {
    const [folder, name] = newestOf(system, 1).split("/"), [tag, zip] = packageOf("0.2.0", system).split("/");
    assert.ok(releases.get(folder)?.files.has(name), "where the app looks");
    assert.ok(releases.get(tag)?.files.has(zip), "and where it's sent");
  }
  for (const { flags } of releases.values()) assert.ok(flags.includes("--latest=false") && flags.includes("--prerelease"), "never the latest: that's the day's data");
  assert.throws(() => putOut(first, ask, source), /already/);
  assert.throws(() => putOut(made("0.1.9"), ask, source), /newer/);
  putOut(made("0.3.0"), ask, source);
  assert.equal(did.filter((one) => one === "create apps-1").length, 1);
});

test("nothing is out that didn't arrive whole, or isn't what was signed", () => {
  const { releases, ask } = github((content) => content.replace("win32", "win33"));
  assert.throws(() => putOut(made("0.2.0"), ask, source), /Nothing is out/);
  assert.ok(releases.get("app-v0.2.0")!.isDraft && !releases.has(APPS));
  const other = made("0.2.0");
  writeFileSync(join(other.packages, zipOf("win32-x64")), "win32-x64 0.2.9");
  assert.throws(() => putOut(other, github().ask, source), /isn't the one described/);
  assert.throws(() => putOut(made("0.2.0"), github().ask, null), /no key/);
});

test("a bad version is taken back with what was signed before, without a key", () => {
  const { releases, ask } = github();
  for (const version of ["0.2.0", "0.3.0"]) putOut(made(version), ask, source);
  const folder = join(made("0.4.0").base, "back");
  assert.throws(() => putBack("0.2.0", "0.3.0", folder, ask, source), /older/);
  putBack("0.3.0", "0.2.0", folder, ask, source);
  assert.ok(releases.get("app-v0.3.0")!.isDraft);
  assert.equal(checkSigned(folder, "0.2.0", source).length, systems.length);
  assert.equal(releases.get(APPS)!.files.get("win32-x64.json"), readFileSync(join(folder, "win32-x64.json"), "utf8"));
});

test("only what was shown is signed, and only by a key the apps know", () => {
  const { texts } = made("0.2.0"), key = readKey(text(own, "privateKey"), source);
  assert.throws(() => signTexts([texts[1], texts[0], texts[2]], seal(texts), "0.2.0", key), /shown/);
  assert.throws(() => signTexts(texts, seal(texts), "0.3.0", key), /Not of version/);
  const free = ["anything"];
  assert.throws(() => signTexts(free, seal(free), "0.2.0", key));
  assert.throws(() => readKey(text(pair(), "privateKey"), source), /word/);
  assert.throws(() => readKey("not-a-key", source), (error: Error) => /can't be read/.test(error.message) && !error.cause);
  assert.throws(() => readKey(text(own, "privateKey"), null), /no key/);
});

test("the spare signs the version with new keys, which stays for the apps before it", () => {
  const { releases, ask } = github(), next = pair(), after: ReleaseSource = { ...source, generation: 2, first: text(next, "publicKey"), spare: text(pair(), "publicKey") }, rescue = { ...after, rescuedBy: source.spare };
  putOut(made("0.2.0"), ask, source);
  assert.throws(() => made("0.3.0", next, rescue), /word/, "its own new key means nothing to the apps there are");
  assert.throws(() => made("0.3.0", own, rescue), /word/, "nor may the first key do it");
  assert.throws(() => made("0.3.0", spare), /word/, "and the spare signs nothing else");
  putOut(made("0.3.0", spare, rescue), ask, rescue);
  putOut(made("0.4.0", next, after), ask, after);
  const reads = (generation: number) => releases.get(appsOf(generation))!.files.get("win32-x64.json")!;
  const trust = (from: ReleaseSource) => readTrust(from);
  assert.equal(trusted(JSON.parse(reads(1)), trust(source), "win32-x64").version, "0.3.0");
  assert.equal(trusted(JSON.parse(reads(2)), trust(after), "win32-x64").version, "0.4.0");
});

test("what signs, builds or takes a version goes out only once a second one has read that commit", () => {
  const guard = { before: "app-v0.1.0", changed: [] as string[], commit: SHA, read: "" };
  assert.equal(unread(guard), null);
  assert.match(unread({ ...guard, changed: ["scripts/app-sign.ts"] })!, /app-sign\.ts.*0123abc/);
  assert.match(unread({ ...guard, before: null })!, /first version/);
  assert.ok(unread({ ...guard, changed: ["a"], read: "0123ab" }), "another commit was read");
  assert.equal(unread({ ...guard, changed: ["a"], read: SHA }), null);
  for (const file of GUARDED) assert.ok(statSync(file).isFile(), file);
});

test("a version says what it is and brings its news", () => {
  const { texts } = made("0.2.0"), sums = Object.fromEntries(systems.map((system) => [system, checksum(Buffer.from(`${system} 0.2.0`))]));
  assert.match(about("Faster.", texts, SHA), /Faster\.[^]*Mac with Intel[^]*0123abc/);
  checkSums(texts, sums);
  assert.throws(() => checkSums(texts, { ...sums, "win32-x64": sums["darwin-x64"] }), /win32-x64/);
  assert.throws(() => checkSums(texts, {}), /Not the packages/);
  assert.equal(newsOf("0.2.0", "# N\n\n## 0.2.0\n\nNew.\n\n## 0.1.0\n\nOld.\n"), "New.");
  assert.throws(() => newsOf("0.2.0", "## 0.2.0\n\n## 0.1.0\n\nOld."), /nothing/);
  assert.ok(newsOf(versionNow(), readFileSync("desktop/news.md", "utf8")), "the version of now has its news");
});

test("only one workflow gets the key, by hand and after all trials", () => {
  const folder = ".github/workflows", texts = readdirSync(folder).map((name) => ({ name, text: readFileSync(join(folder, name), "utf8") }));
  assert.deepEqual(texts.filter(({ text: one }) => /app-release\b|APP_KEY|APP_SPARE/.test(one)).map(({ name }) => name), ["app-release.yml"]);
  // One put together from parts, or all secrets at once, would slip through the line above.
  for (const { name, text: one } of texts) {
    assert.doesNotMatch(one, /secrets\s*\[|toJSON\(\s*secrets|secrets:\s*inherit/i, name);
    for (const [, called] of one.matchAll(/^\s*environment:(.*(?:\n\s+(?:name|url):.*)*)/gm)) assert.doesNotMatch(called, /\$\{\{/, name);
  }
  const { text: ours } = texts.find(({ name }) => name === "app-release.yml")!;
  assert.match(ours, /^on:\n {2}workflow_dispatch:\n {4}inputs:\n {6}read:[^]*?\npermissions:\n {2}contents: read\n/m);
  assert.equal(ours.match(/secrets\./g)?.length, 2);
  assert.doesNotMatch(ours, /continue-on-error|always\(\)|failure\(\)|cancelled\(\)/, "nothing goes on past a trial that failed");
  for (const [, action] of ours.matchAll(/uses: (.*)/g)) assert.match(action, /^actions\/[a-z-]+@[\da-f]{40} # v/);
  const release = ours.slice(ours.indexOf("\n  release:")).replace(/#.*/g, "");
  assert.doesNotMatch(release, /npm|packaging\//, "nothing from outside runs beside the key");
});

test("the data's releases and the apps' keep out of each other's way", () => {
  const apps = [APPS, ...["0.2.0", "0.10.0"].map(tagOf)].map((tagName) => ({ tagName, isDraft: false }));
  assert.deepEqual(surplus(apps), []);
  assert.equal(newestDay(apps), null);
  assert.ok(![...systems.map(signedOf), ...systems.map(zipOf)].includes("manifest.json"));
});

test("two keys are made once, the first straight to GitHub and the spare into a file", () => {
  const folder = mkdtempSync(join(tmpdir(), "stock-desk-keys-")), file = join(folder, "spare"), asked: { args: string[]; input?: string }[] = [];
  const gh = (names: string[], fails = false) => (args: string[], input?: string) => {
    asked.push({ args, input });
    if (args[1] === "set" && fails) throw new Error(`refused ${input}`);
    return args[1] === "list" ? JSON.stringify(names.map((name) => ({ name }))) : "";
  };
  assert.throws(() => makeKeys(file, { ask: gh(["APP_KEY"]), source: null }), /already/);
  assert.throws(() => makeKeys(file, { ask: gh([]), source }), /already/);
  assert.throws(() => makeKeys(file, { isAgain: true, ask: gh([]), source: null }), /no keys yet/);
  const made = makeKeys(file, { ask: gh([]), source: null }), { args, input = "" } = asked.at(-1)!, kept = readFileSync(file, "utf8");
  assert.ok(!args.includes(input) && args.includes("app-release"), "not where other programs could read it");
  assert.ok(readKey(input, made));
  assert.equal(made.generation, 1);
  if (process.platform !== "win32") assert.equal(statSync(file).mode & 0o777, 0o600);
  assert.throws(() => makeKeys(file, { ask: gh([]), source: null }), /spare/, "a spare is never written over");
  assert.throws(() => makeKeys(join(folder, "other"), { ask: gh([], true), source: null }), (error: Error) => /belongs to nothing/.test(error.message) && !error.cause);
  const second = makeKeys(join(folder, "second"), { isAgain: true, ask: gh(["APP_KEY"]), source: made });
  assert.equal(second.generation, 2);
  assert.ok(readKey(kept, second), "the spare from the file signs the version with the new pair");
});

test("no key is in the repository before the owner has made one", () => assert.equal(sourceNow(), null));
