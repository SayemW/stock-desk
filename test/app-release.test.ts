import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { generateKeyPairSync } from "node:crypto";
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { homedir, tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { checksum, newestOf, packageOf, readTrust, trusted } from "../desktop/description.ts";
import { makeKeys, placeOf } from "../scripts/app-keys.ts";
import { putBack, putOut } from "../scripts/app-publish.ts";
import { appsOf, checkSums, downloads, DOWNLOADS, newsOf, readKey, seal, signedOf, signTexts, sourceNow, systems, tagOf, versionNow, writeTexts, zipOf, type ReleaseSource } from "../scripts/app-release.ts";
import { about, GUARDED, unread } from "../scripts/app-show.ts";
import { DATA_TAG } from "../src/shared/manifest.ts";
import { OWNERS_TAG } from "../src/shared/owners.ts";

const FEED = "https://updates.test/", SHA = "0123abc";
const pair = () => generateKeyPairSync("ed25519");
const text = (key: ReturnType<typeof pair>, half: "publicKey" | "privateKey") => half === "publicKey"
  ? key.publicKey.export({ format: "der", type: "spki" }).toString("base64") : key.privateKey.export({ format: "der", type: "pkcs8" }).toString("base64");
const own = pair(), spare = pair(), source: ReleaseSource = { generation: 1, first: text(own, "publicKey"), spare: text(spare, "publicKey"), feed: FEED }, APPS = appsOf(1);

const sumsOf = (packages: string) => Object.fromEntries([...systems.map((system) => [system, zipOf(system)]), ...Object.entries(DOWNLOADS)]
  .map(([name, file]) => [name, checksum(readFileSync(join(packages, file)))]));
/** The packages of a version, described and signed as the workflow does it. */
function made(version: string, by = own, from = source) {
  const base = mkdtempSync(join(tmpdir(), "stock-desk-release-")), [packages, signed] = ["packages", "signed"].map((name) => join(base, name));
  for (const folder of [packages, signed]) mkdirSync(folder);
  for (const system of systems) writeFileSync(join(packages, zipOf(system)), `${system} ${version}`);
  for (const file of downloads) writeFileSync(join(packages, file), `${file} ${version}`);
  const texts = writeTexts(version, from.generation, packages, base), done = signTexts(texts, seal(texts), version, readKey(text(by, "privateKey"), from));
  done.forEach((one, i) => writeFileSync(join(signed, signedOf(systems[i])), JSON.stringify(one)));
  return { base, packages, signed, texts, version, news: "News.", commit: SHA, sums: sumsOf(packages) };
}

/** GitHub's releases, as far as `gh` is asked here; `spoil` changes what arrives. The latest is only what was made it, and none that is hidden. */
function github(spoil = (content: string) => content) {
  const releases = new Map<string, { isDraft: boolean; name: string; flags: string[]; files: Map<string, string> }>(), did: string[] = [], latest: string[] = [];
  const put = (tag: string, files: string[]) => { for (const file of files) releases.get(tag)!.files.set(file.split(/[\\/]/).at(-1)!, spoil(readFileSync(file, "utf8"))); };
  const title = (rest: string[]) => (rest.includes("--title") ? rest[rest.indexOf("--title") + 1] : null);
  const ask = (...[, what, tag, ...rest]: string[]): string => {
    const files = rest.filter((one) => /\.(zip|json|dmg|exe)$/.test(one));
    if (what === "list") return JSON.stringify([...releases].map(([tagName, { isDraft, name }]) => ({ tagName, isDraft, name })));
    if (what === "view") return JSON.stringify({ assets: [...releases.get(tag)!.files].map(([name, content]) => ({ name, size: content.length, digest: `sha256:${checksum(Buffer.from(content))}` })) });
    did.push(`${what} ${tag}`);
    if (what === "create") releases.set(tag, { isDraft: rest.includes("--draft"), name: title(rest) ?? tag, flags: rest, files: new Map() });
    if (what === "create" || what === "upload") put(tag, files);
    if (what === "edit") Object.assign(releases.get(tag)!, { isDraft: rest.includes("--draft") || releases.get(tag)!.isDraft && !rest.includes("--draft=false"), name: title(rest) ?? releases.get(tag)!.name });
    if (rest.includes("--latest")) latest.push(tag);
    if (what === "delete-asset") releases.get(tag)!.files.delete(rest[0]);
    if (what === "download") for (const name of files) writeFileSync(join(rest[1], name), releases.get(tag)!.files.get(name)!);
    return "";
  };
  return { releases, did, ask, latest: () => latest.findLast((tag) => !releases.get(tag)!.isDraft) };
}

test("a version goes out whole, and what the apps read is changed last", () => {
  const { releases, did, ask, latest } = github(), first = made("0.2.0");
  putOut(first, ask, source);
  assert.deepEqual(did, ["create app-v0.2.0", "edit app-v0.2.0", "create apps-1", "upload apps-1"]);
  for (const system of systems) {
    const [folder, name] = newestOf(system, 1).split("/"), [tag, zip] = packageOf("0.2.0", system).split("/");
    assert.ok(releases.get(folder)?.files.has(name), "where the app looks");
    assert.ok(releases.get(tag)?.files.has(zip), "and where it's sent");
  }
  assert.equal(latest(), "app-v0.2.0", "its downloads are found there");
  const isPrerelease = (tag: string) => releases.get(tag)!.flags.includes("--prerelease");
  assert.ok(isPrerelease(APPS) && !isPrerelease("app-v0.2.0"), "what the apps read can never be the latest");
  writeFileSync(join(first.packages, zipOf("win32-x64")), "another");
  assert.throws(() => putOut(first, ask, source), /isn't the one/);
  assert.throws(() => putOut(made("0.1.9"), ask, source), /newer/);
  putOut(made("0.3.0"), ask, source);
  assert.equal(latest(), "app-v0.3.0");
  assert.equal(did.filter((one) => one === "create apps-1").length, 1);
});

test("one that was cut off goes on where it was, and never with other packages", () => {
  for (const at of ["edit app-v0.2.0", "create apps-1", "upload apps-1"]) {
    const { releases, did, ask } = github(), first = made("0.2.0");
    const cut = (...args: string[]) => { if (`${args[1]} ${args[2]}` === at) throw new Error("cut off"); return ask(...args); };
    assert.throws(() => putOut(first, cut, source), /cut off/);
    putOut(first, ask, source);
    assert.equal(did.filter((one) => one === "create app-v0.2.0").length, 1);
    assert.ok(!releases.get("app-v0.2.0")!.isDraft && releases.get(APPS)!.files.size === systems.length);
    releases.get("app-v0.2.0")!.files.set(zipOf("win32-x64"), "another");
    assert.throws(() => putOut(first, ask, source), (error: Error) => /another app-v0\.2\.0/.test(error.message) && !/deleted/.test(error.message));
    releases.get("app-v0.2.0")!.isDraft = true;
    assert.throws(() => putOut(first, ask, source), /may be deleted/);
  }
});

test("nothing is out that didn't arrive whole, or isn't what was signed", () => {
  const { releases, ask } = github((content) => content.replace("win32", "win33"));
  assert.throws(() => putOut(made("0.2.0"), ask, source), /Nothing is out/);
  assert.ok(releases.get("app-v0.2.0")!.isDraft && !releases.has(APPS));
  const other = made("0.2.0");
  writeFileSync(join(other.packages, zipOf("win32-x64")), "win32-x64 0.2.9");
  assert.throws(() => putOut(other, github().ask, source), /isn't the one described/);
  assert.throws(() => putOut(made("0.2.0"), github().ask, null), /no key/);
  const third = made("0.2.0");
  writeFileSync(join(third.packages, DOWNLOADS.windows), "another");
  assert.throws(() => putOut(third, github().ask, source), /Not what was made: windows/);
});

test("a bad version is taken back with what was signed before, without a key", () => {
  const { releases, ask, latest } = github();
  for (const version of ["0.2.0", "0.3.0"]) putOut(made(version), ask, source);
  assert.throws(() => putBack("0.3.0", "0.3.0", ask, source), /older/);
  assert.throws(() => putBack("0.4.0", "0.3.0", ask, source), /no app-v0\.4\.0/);
  assert.throws(() => putBack("0.2.0", undefined, ask, source), /app-v0\.3\.0 already/, "that would take away the newer one's");
  putBack("0.3.0", "0.2.0", ask, source);
  assert.ok(releases.get("app-v0.3.0")!.isDraft);
  assert.equal(latest(), "app-v0.2.0");
  for (const system of systems) assert.equal(releases.get(APPS)!.files.get(signedOf(system)), releases.get("app-v0.2.0")!.files.get(signedOf(system)));
  assert.throws(() => putOut(made("0.3.0"), ask, source), /taken back/, "a second try of its run doesn't bring it back");
});

test("the first version is taken back too, and the first one after a rescue", () => {
  const { releases, ask } = github(), after: ReleaseSource = { ...source, generation: 2, first: text(spare, "publicKey"), spare: text(pair(), "publicKey") };
  putOut(made("0.2.0"), ask, source);
  putBack("0.2.0", undefined, ask, source);
  assert.ok(releases.get("app-v0.2.0")!.isDraft);
  assert.equal(releases.get(APPS)!.files.size, 0, "which an app reads as no newer one");
  putOut(made("0.3.0"), ask, source);
  putOut(made("0.4.0", spare, after), ask, after);
  assert.throws(() => putBack("0.4.0", "0.3.0", ask, after), /Untrusted/);
  putBack("0.4.0", undefined, ask, after);
  assert.equal(releases.get(appsOf(2))!.files.size, 0);
  assert.equal(releases.get(APPS)!.files.size, systems.length, "what's there for the apps before stays");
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
  const files = execFileSync("git", ["ls-files", "--", ...GUARDED], { encoding: "utf8" }).split("\n");
  for (const file of ["desktop/main.mjs", "desktop/preload.cjs", "desktop/source.json", "packaging/package-lock.json", "scripts/app-sign.ts", ".github/workflows/daily.yml", "package-lock.json", "test/app-release.test.ts"]) assert.ok(files.includes(file), file);
  assert.ok(!files.includes("desktop/news.md"));
});

test("a version says what it is and brings its news", () => {
  const { texts, packages, sums } = made("0.2.0");
  assert.match(about("Faster.", texts, SHA), /Faster\.[^]*Mac with Intel[^]*0123abc/);
  checkSums(packages, sums);
  assert.throws(() => checkSums(packages, { ...sums, windows: sums.mac }), /windows/);
  assert.throws(() => checkSums(packages, {}), /Not what was made/);
  assert.equal(newsOf("0.2.0", "# N\n\n## 0.2.0\n\nNew.\n\n## 0.1.0\n\nOld.\n"), "New.");
  assert.throws(() => newsOf("0.2.0", "## 0.2.0\n\n## 0.1.0\n\nOld."), /nothing/);
  assert.ok(newsOf(versionNow(), readFileSync("desktop/news.md", "utf8")), "the version of now has its news");
});

/** What a workflow says that isn't known to be right: names the environments and secrets, and the workflows of others. */
function strange(name: string, workflow: string): string[] {
  const ours = name === "app-release.yml", lines = workflow.split(/\r\n|[\r\n\u0085\u2028\u2029]/).filter((line) => !/^\s*#/.test(line) || line.includes("${{"));
  const secret = ours ? /^secrets\.APP_(KEY|SPARE) \}\}$/ : /^secrets\.(SEC_CONTACT|CLOUDFLARE_API_TOKEN|CLOUDFLARE_ACCOUNT_ID) \}\}$/;
  return lines.filter((line) => {
    // Nor in another way of writing it: with signs in place of letters, or a name of its own for a part.
    if (/\\|^\s*\? |<<:|app[-_](release|key|spare)/i.test(line) && !(ours && /^(name: |concurrency:| {2}group: app-release$| {4}environment: app-release$| {10}APP_(KEY|SPARE): )/.test(line))) return true;
    if (/environment/i.test(line) && line !== `    environment: ${ours ? "app-release" : "host"}`) return true;
    if (/\buses\b/i.test(line) && !/^ {4,6}(- )?( {2})?uses: (actions\/[a-z-]+(\/[a-z]+)?@(v\d+|[\da-f]{40} # v[\d.]+)|\.\/\.github\/workflows\/[a-z-]+\.yml)$/.test(line)) return true;
    return [...line.matchAll(/secrets/gi)].some(({ index }) => !secret.test(line.slice(index)));
  });
}

test("only one workflow gets the key, by hand and after all trials", () => {
  const folder = ".github/workflows", texts = readdirSync(folder).map((name) => ({ name, text: readFileSync(join(folder, name), "utf8") }));
  for (const { name, text: one } of texts) assert.deepEqual(strange(name, one), [], name);
  const around = ["    environment: app-release", "    environment: App-Release", "          K: ${{ secrets.app_key }}", "          K: ${{ secrets.APP_KEY }}", "          K: ${{ join(secrets.*, ',') }}",
    "          K: ${{ toJSON(secrets) }}", "          K: ${{ secrets['APP_KEY'] }}", "    secrets: inherit", '    environment: "app\\x2drelease"', "    \"environment\": ${{ format('{0}', 1) }}", "    environment:", "    environment: host # app-release",
    "    uses: someone/else/.github/workflows/x.yml@main", "    uses: actions/else/.github/workflows/x.yml@v1", '    ? "environ\\', "    # a line of its own\r    environment: app-release", "          K: ${{ secrets.SEC_CONTACT || secrets.APP_KEY }}", "          # echo ${{ secrets.APP_KEY }}"];
  for (const line of around) assert.notDeepEqual(strange("other.yml", line), [], line);
  const { text: ours } = texts.find(({ name }) => name === "app-release.yml")!;
  assert.match(ours, /^on:\n {2}workflow_dispatch:\n {4}inputs:\n {6}read:[^]*?\npermissions:\n {2}contents: read\n/m);
  assert.equal(ours.match(/secrets\./g)?.length, 2);
  assert.doesNotMatch(ours, /continue-on-error|always\(\)|failure\(\)|cancelled\(\)/, "nothing goes on past a trial that failed");
  for (const [, action] of ours.matchAll(/uses: (.*)/g)) assert.match(action, /^actions\/[a-z-]+@[\da-f]{40} # v/);
  const release = ours.slice(ours.indexOf("\n  release:")).replace(/#.*/g, "");
  assert.doesNotMatch(release, /npm|packaging\//, "nothing from outside runs beside the key");
});

test("the data's releases and the apps' keep out of each other's way", () => {
  assert.ok(![APPS, ...["0.2.0", "0.10.0"].map(tagOf)].some((tag) => [DATA_TAG, OWNERS_TAG].includes(tag)));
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
  assert.throws(() => makeKeys("spare-key.txt", { ask: gh([]), source: null }), /outside/, "never into a public repository");
  assert.deepEqual([placeOf("~/spare-key.txt"), placeOf("~\\spare-key.txt")].map((one) => one.startsWith(homedir())), [true, true]);
  const made = makeKeys(file, { ask: gh([]), source: null }), { args, input = "" } = asked.at(-1)!, kept = readFileSync(file, "utf8");
  assert.ok(!args.includes(input) && args.includes("app-release"), "not where other programs could read it");
  assert.ok(readKey(input, made));
  assert.equal(made.generation, 1);
  if (process.platform !== "win32") assert.equal(statSync(file).mode & 0o777, 0o600);
  assert.throws(() => makeKeys(file, { ask: gh([]), source: null }), /spare/, "a spare is never written over");
  assert.throws(() => makeKeys(join(folder, "other"), { ask: gh([], true), source: null }), (error: Error) => /belongs to nothing/.test(error.message) && !error.cause);
  const old = join(folder, "old"), next = join(folder, "second"), before = asked.length;
  writeFileSync(old, text(pair(), "privateKey"));
  for (const wrong of [old, join(folder, "missing")]) assert.throws(() => makeKeys(next, { old: wrong, ask: gh(["APP_KEY"]), source: made }));
  assert.throws(() => makeKeys(next, { old: file, ask: gh([]), source: null }), /isn't the spare/);
  assert.equal(asked.length, before, "without the old spare the key at GitHub stays");
  const second = makeKeys(next, { old: file, ask: gh(["APP_KEY"]), source: made });
  assert.equal(second.generation, 2);
  assert.ok(readKey(kept, second), "the spare from the file signs the version with the new pair");
});

test("no key is in the repository before the owner has made one", () => assert.equal(sourceNow(), null));
