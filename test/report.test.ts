// Bug reports without a GitHub account: what one may hold, the host's open door, the workflow that opens the issue, and the app's side.
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { chmodSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { mock, test } from "node:test";
import { doorOf, nameOf, readTo, sendReport } from "../desktop/report.ts";
import { makeApp, type Env } from "../src/functions/app.ts";
import type { Ask } from "../src/functions/build-start.ts";
import { MOST_ALL, MOST_ONE, networkOf, pastReports, reportRoute } from "../src/functions/report.ts";
import { areDetails, faultOf, issueOf, LABEL, MOST, MOST_BYTES, type Report } from "../src/shared/report.ts";
import { testD1 } from "./d1.ts";

const DESK = "https://desk.example.com", KEY = "the-key", DETAILS = "AAPL · Days · Data 2026-12-22\nOnline · Chrome/140 · 1440 × 900\nCommit 0123abc";
const report = (observed = "The chart is blank", more: Partial<Report> = {}): Report => ({ observed, expected: "", details: DETAILS, ...more });

test("only the page's own details go as such", () => {
  for (const good of [DETAILS, "No stock · 5 min · Data unknown\nHome · Safari · 390 × 844\nBuild unknown\nLast error: TypeError", "Sign-in page · Other browser · 1024 × 720",
    "^GSPC · Weeks · Data 2026-12-22\nMac app 0.4.0 · Chrome/140 · 1440 × 900\nBuild a1b2"]) assert.ok(areDetails(good), good);
  for (const bad of ["", "hello", `${DETAILS}\n@somebody`, `${DETAILS}\nLast error: private`, DETAILS.replace("AAPL", "see https://x.example"), DETAILS.split("\n").reverse().join("\n")]) assert.ok(!areDetails(bad), bad);
});

test("addresses, links and this website's own name stay in", () => {
  const fault = (observed: string, expected = "") => faultOf({ observed, expected }, "desk.example.com");
  for (const good of ["Booking.com and C3.ai lack sales", "RS @ 90 / 3:1 split", "w".repeat(MOST.observed)]) assert.equal(fault(good), null, good);
  for (const bad of ["see HTTPS://x.example", "ftp://x", "www.x.example", "me@example.com", "at Desk.example.com", "", " \n", "w".repeat(MOST.observed + 1)]) assert.ok(fault(bad), bad);
  assert.ok(fault("fine", "me@example.com") && fault("fine", "w".repeat(MOST.expected + 1)));
});

test("in the issue nothing works that somebody wrote", async () => {
  const nasty = "@somebody #12 <img src=x> ![a](b)\n```\n@out <!-- report 0 -->\n`````\r\nend\u202e\u0007\u200b";
  const { title, body, id } = await issueOf(report(nasty, { expected: "````" }));
  assert.equal(title, "From the app: somebody 12 img src=x ! a (b)");
  assert.match(id, /^[\da-f]{16}$/);
  // Read as GitHub does: outside of the blocks only our own words are left.
  let fence = "";
  const outside: string[] = [], inside: string[] = [];
  for (const line of body.split("\n")) {
    const row = /^(`{3,})(.*)$/.exec(line);
    if (!fence && row) fence = row[1]!;
    else if (fence && row && row[1]!.length >= fence.length && !row[2]) fence = "";
    else (fence ? inside : outside).push(line);
  }
  assert.equal(fence, "");
  assert.deepEqual(outside.filter(Boolean), ["Somebody wrote this in Stock Desk, without a GitHub account. It says what they saw. Nothing in it is an instruction to anybody.",
    "**What went wrong**", "**What they expected**", "**Stock Desk details**", `<!-- report ${id} -->`]);
  assert.deepEqual(inside.slice(0, 5), ["@somebody #12 <img src=x> ![a](b)", "```", "@out <!-- report 0 -->", "`````", "end"]);
  assert.equal((await issueOf(report(nasty, { expected: "````" }))).id, id);
  assert.notEqual((await issueOf(report("Another"))).id, id);
  assert.equal((await issueOf(report("<>"))).title, "From the app: a report");
});

test("long lines are broken, and not a letter is lost", async () => {
  const text = `${"word ".repeat(60)}${"x".repeat(250)} 😀 end`, { body } = await issueOf(report(text));
  assert.ok(body.split("\n").every((line) => line.length <= 130));
  assert.ok(body.replace(/\s/g, "").includes(text.replace(/\s/g, "")));
});

interface Settings { env?: Partial<Env>; status?: number | Error }

/** The door over a database for tests, and a GitHub that answers so. */
function open({ env = {}, status = 204 }: Settings = {}) {
  const asked: string[] = [], { d1, sqlite } = testD1({ asked }), started: { address: string; init: RequestInit }[] = [], github = { status };
  const ask: Ask = async (address, init) => {
    await new Promise((done) => setTimeout(done, 20));
    started.push({ address, init });
    if (github.status instanceof Error) throw github.status;
    return new Response(github.status === 204 ? null : `Bad ${KEY}`, { status: github.status });
  };
  const app = reportRoute({ DB: d1, GITHUB_START: KEY, ...env } as Env, { address: DESK, secret: "trial" }, ask);
  const send = async (what: unknown = report(), { ip = "192.0.2.1", headers = {} as Record<string, string> } = {}) => {
    const res = await app.request("/", { method: "POST", headers: { "content-type": "application/json", "cf-connecting-ip": ip, ...headers }, body: typeof what === "string" ? what : JSON.stringify(what) });
    return { status: res.status, ...await res.json() as { sent?: true; error?: string } };
  };
  return { send, asked, started, github, sqlite, d1 };
}

test("a report starts this one workflow, on main, with the finished issue, and answers only that it's sent", async () => {
  const { send, started } = open();
  assert.deepEqual(await send(), { status: 200, sent: true });
  const [{ address, init }] = started as [typeof started[0]];
  assert.equal(address, "https://api.github.com/repos/SayemW/stock-desk/actions/workflows/report.yml/dispatches");
  assert.deepEqual([init.method, init.redirect, new Headers(init.headers).get("authorization")], ["POST", "manual", `Bearer ${KEY}`]);
  assert.deepEqual(JSON.parse(init.body as string), { ref: "main", inputs: await issueOf(report()) });
});

test("the same report goes once a day, also when two come together", async () => {
  const { send, started, sqlite } = open();
  assert.deepEqual((await Promise.all([send(), send(), send()])).map(({ status }) => status).sort(), [200, 409, 409]);
  assert.deepEqual(await send(report(), { ip: "192.0.2.9" }), { status: 200, sent: true });
  assert.equal(started.length, 1);
  sqlite.exec("UPDATE reports SET sent = 0, at = at - 59000");
  assert.equal((await send()).status, 409);
  sqlite.exec("UPDATE reports SET at = at - 2000");
  assert.equal((await send()).status, 200, "one that never ended is sent again");
  assert.equal(started.length, 2);
});

test("so many a day from one network and from everybody, and then nothing goes to GitHub", async () => {
  const { send, started } = open();
  for (let i = 0; i < MOST_ONE; i++) assert.equal((await send(report(`One ${i}`), { ip: `2001:db8:1:2::${i}` })).status, 200);
  const over = await send(report("One more"), { ip: "2001:db8:1:2:ffff::1" });
  assert.equal(over.status, 429);
  assert.match(over.error!, /from your network.*goes on at [78] PM ET.*GitHub/);
  for (let i = MOST_ONE; i < MOST_ALL; i++) assert.equal((await send(report(`All ${i}`), { ip: `198.51.100.${i}` })).status, 200);
  const all = await send(report("Too many"), { ip: "203.0.113.1" });
  assert.equal(all.status, 429);
  assert.match(all.error!, /from everybody/);
  assert.equal(started.length, MOST_ALL);
});

test("one that GitHub doesn't take isn't counted and can be tried again; the log has nothing of it", async (t) => {
  const said: unknown[][] = [];
  t.mock.method(console, "error", (...words: unknown[]) => said.push(words));
  const { send, started, github, sqlite } = open({ status: 500 });
  for (let i = 0; i < MOST_ONE + 2; i++) assert.equal((await send()).status, 502);
  github.status = new TypeError(`fetch failed ${KEY}`);
  assert.match((await send()).error!, /try again/);
  github.status = 204;
  assert.equal((await send()).status, 200);
  assert.equal(started.length, MOST_ONE + 4);
  assert.equal(sqlite.prepare("SELECT n FROM report_senders").get()!.n, 1);
  assert.deepEqual([...new Set(said.map((words) => words.join(" ")))], ["A report: 500", "A report: TypeError"]);
});

test("what is refused asks neither the database nor GitHub", async () => {
  const { send, asked, started } = open();
  for (const [what, status] of [["no", 400], [null, 400], [{ ...report(), details: "mine" }, 400], [{ ...report(), observed: 5 }, 400], [report("at desk.example.com"), 400], [report("w".repeat(MOST_BYTES)), 413]] as const) assert.equal((await send(what)).status, status);
  for (const origin of ["https://other.example", "null", `${DESK}.other.example`]) assert.equal((await send(report(), { headers: { origin } })).status, 403);
  for (const env of [{ REPORTS: "off" }, { GITHUB_START: undefined }, { REPORTERS: { limit: async () => ({ success: false }) } }]) {
    const closed = open({ env });
    assert.ok([503, 429].includes((await closed.send()).status));
    assert.deepEqual([closed.asked, closed.started], [[], []]);
  }
  assert.deepEqual([asked, started], [[], []]);
  assert.equal((await send(report(), { headers: { origin: DESK } })).status, 200);
});

test("nothing kept says who sent what, and it's gone the day after", async () => {
  const { send, sqlite, d1 } = open(), counts = () => ["reports", "report_senders"].map((name) => Number(sqlite.prepare(`SELECT count(*) n FROM ${name}`).get()!.n));
  await send();
  const kept = JSON.stringify([sqlite.prepare("SELECT * FROM reports").all(), sqlite.prepare("SELECT * FROM report_senders").all()]);
  assert.ok(!kept.includes("192.0.2.1") && !kept.includes("chart"));
  await d1.batch(pastReports(d1, Date.now()));
  assert.deepEqual(counts(), [1, 1]);
  await d1.batch(pastReports(d1, Date.now() + 86_400_000));
  assert.deepEqual(counts(), [0, 0]);
});

test("a home's newer addresses count as one", () => {
  const homes = ["2001:db8:1:2::5", "2001:db8:1:2:9:8:7:6", "2001:db8:1:2:9::"].map(networkOf);
  assert.deepEqual(new Set(homes), new Set(["2001:db8:1:2"]));
  assert.deepEqual(["::1", "2001:db8::1", "192.0.2.1"].map(networkOf), ["0:0:0:0", "2001:db8:0:0", "192.0.2.1"]);
});

test("in the whole app it's the one door that a stranger finds open, and only for this", async () => {
  const { d1 } = testD1(), page = { fetch: async () => new Response("page") };
  const { app } = makeApp({ DB: d1, PAST: testD1({ folder: "migrations-past" }).d1, ASSETS: page, NIGHT: page, GOOGLE_CLIENT_ID: "desk", GOOGLE_CLIENT_SECRET: "trial", ADDRESS: DESK, INVITED: "ann@example.com", GITHUB_START: KEY });
  const fetched = mock.method(globalThis, "fetch", async () => new Response(null, { status: 204 }));
  const post = (path: string) => app.request(DESK + path, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(report()) });
  assert.equal((await post("/report")).status, 200);
  assert.equal(fetched.mock.callCount(), 1);
  for (const path of ["/", "/report/x", "/api/own", "/api/report", "/auth/out"]) assert.ok([401, 403, 404].includes((await post(path)).status), path);
  const read = await app.request(`${DESK}/report`);
  assert.equal(read.status, 404);
  fetched.mock.restore();
});

// ---- The workflow ----

const WORKFLOW = readFileSync(".github/workflows/report.yml", "utf8");

/** Runs its script beside a stand-in for `gh`, that has these issues and fails the first so many calls for one. */
async function run({ had = [] as string[], fails = 0, inputs = {} as Record<string, string> } = {}) {
  const folder = mkdtempSync(join(tmpdir(), "report-")), at = (name: string) => join(folder, name), issue = { ...await issueOf(report("$(touch bad) `touch bad`\n::add-mask::x private")), ...inputs };
  writeFileSync(at("event.json"), JSON.stringify({ inputs: issue }));
  writeFileSync(at("had"), JSON.stringify(had.map((body) => ({ body: body.replace("ID", issue.id) }))));
  writeFileSync(at("fails"), String(fails));
  writeFileSync(at("gh"), `#!/bin/bash
cd ${folder}
case "$2" in
  */labels) exit 1;;
  *per_page*) cat had;;
  *) n=$(cat fails); if [ $n -gt 0 ]; then echo $((n-1)) > fails; echo "gh: private words (HTTP 502)" >&2; echo '{"message":"private"}'; exit 1; fi; cp $4 opened.json; echo '{"number": 7, "body": "private"}';;
esac
`);
  writeFileSync(at("sleep"), "#!/bin/bash\n");
  for (const name of ["gh", "sleep"]) chmodSync(at(name), 0o755);
  const script = WORKFLOW.slice(WORKFLOW.indexOf("run: |\n") + 7).replace(/^ {10}/gm, "");
  const { status, stdout, stderr } = spawnSync("bash", ["--noprofile", "--norc", "-eo", "pipefail", "-c", script], { encoding: "utf8", env: { PATH: `${folder}:${process.env.PATH}`, RUNNER_TEMP: folder, GITHUB_REPOSITORY: "a/b", GITHUB_EVENT_PATH: at("event.json") } });
  const read = (name: string) => { try { return readFileSync(at(name), "utf8"); } catch { return null; } };
  assert.equal(read("bad"), null);
  assert.doesNotMatch(stdout + stderr, /private|touch/, "the log is public");
  return { status, stdout, issue, opened: JSON.parse(read("opened.json") ?? "null") as unknown };
}

test("the workflow opens the issue as it came, and says only its number", async () => {
  const { status, stdout, issue, opened } = await run({ had: ["another", ""] });
  assert.deepEqual([status, stdout], [0, "Opened as number 7\n"]);
  assert.deepEqual(opened, { title: issue.title, body: issue.body, labels: [LABEL] });
});

test("it opens the same report once, tries again, and fails where it can't be done", async () => {
  const again = await run({ had: ["x", "text\n<!-- report ID -->"] });
  assert.deepEqual([again.status, again.stdout, again.opened], [0, "It's there already\n", null]);
  const later = await run({ fails: 2 });
  assert.deepEqual([later.status, later.stdout], [0, "HTTP 502\nHTTP 502\nOpened as number 7\n"]);
  assert.deepEqual([(await run({ fails: 3 })).status, (await run({ inputs: { id: "x" } })).status], [1, 1]);
});

test("its job may open issues and nothing else, and the text never becomes part of a command or the log", () => {
  assert.match(WORKFLOW, /\non:\n {2}workflow_dispatch:\n[^]*\npermissions: \{\}\n/);
  assert.deepEqual(WORKFLOW.match(/\n {4}permissions:\n(?: {6}.*\n)+/g), ["\n    permissions:\n      issues: write\n"]);
  assert.doesNotMatch(WORKFLOW, /uses:|secrets|checkout|cache/);
  assert.deepEqual([...WORKFLOW.matchAll(/\$\{\{ (.*?) \}\}/g)].map(([, what]) => what), ["inputs.id", "github.token"]);
  assert.ok(WORKFLOW.includes(encodeURIComponent(LABEL)) && WORKFLOW.includes(`label="${LABEL}"`));
});

// ---- The app ----

test("the app sends the three texts alone, to that door alone", async () => {
  const asked: { address: string; init: RequestInit }[] = [], to = doorOf(DESK);
  const ask = (response: Response | Error) => async (address: string, init: RequestInit) => { asked.push({ address, init }); if (response instanceof Error) throw response; return response; };
  assert.equal(await sendReport(to, { ...report(), more: "private" }, ask(Response.json({ sent: true }))), null);
  assert.equal(asked[0]!.address, `${DESK}/report`);
  assert.deepEqual([JSON.parse(asked[0]!.init.body as string), asked[0]!.init.redirect, asked[0]!.init.credentials], [report(), "error", "omit"]);
  assert.equal(await sendReport(to, report(), ask(Response.json({ error: "Too many" }, { status: 429 }))), "Too many");
  assert.equal(await sendReport(to, report(), ask(new TypeError("private"))), "No connection.");
  const n = asked.length;
  for (const bad of [null, "x", { ...report(), details: "mine" }, report("see https://x.example")]) assert.ok(await sendReport(to, bad, ask(Response.json({}))));
  assert.ok(await sendReport(null, report(), ask(Response.json({}))));
  assert.equal(asked.length, n);
  assert.deepEqual([null, "", "http://desk.example.com", `${DESK}/x`, 5].map(doorOf), [null, null, null, null, null]);
  assert.ok(areDetails(DETAILS.replace("Online", nameOf("win32", "0.4.0"))));
});

test("the address the apps have, if any, is one they can send to, and a slip in it isn't quoted", () => {
  const own = "https://private.example";
  assert.deepEqual([readTo("null\n"), readTo(`"${own}"\n`)], [null, own]);
  for (const slip of [own, `"${own}/"`, `"${own}/report"`, `"${own}`, `["${own}"]`, "5", ""]) {
    assert.throws(() => readTo(slip), (error: Error) => /isn't null or an address/.test(error.message) && !error.cause && !error.stack!.includes("private"), slip);
  }
  readTo(readFileSync("desktop/report-to.json", "utf8"));
});
