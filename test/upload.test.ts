// The uploads to the host: what they say in the public log, in which order they go, when they go back, and
// what their workflows may do.
import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { test } from "node:test";
import { told } from "../scripts/host-tool.ts";
import { faultOf, lookOnce, shut } from "../scripts/look.ts";
import { isDue, isEarlyDue, isFirstDue } from "../src/shared/night-due.ts";
import { putBack } from "../scripts/put-back.ts";
import { mustBeNewNight, send, steps, waitsFor } from "../scripts/upload.ts";
import { FORM } from "../src/shared/ready.ts";

const workflow = (file: string) => readFileSync(`.github/workflows/${file}`, "utf8");
const AT = { app: "https://stock-desk.somebody.workers.dev", night: "https://stock-desk-night.somebody.workers.dev" };

test("the log says how much was sent, and nothing of the account, the people or the prices", () => {
  assert.equal(told("\u001b[32mTotal Upload: 236.05 KiB / gzip: 61.96 KiB\u001b[39m"), "Total Upload: 236.05 KiB / gzip: 61.96 KiB");
  assert.equal(told("A request to the host's API (/accounts/0123abcd/d1/database/x) failed. me@example.com [code: 7403]"), "[code: 7403]");
  assert.equal(told("somebody.workers.dev: Uploaded 3 of 9 assets for me@example.com"), "Uploaded 3 of 9 assets");
  for (const line of [
    "  https://stock-desk.somebody.workers.dev", "INSERT INTO past_days VALUES ('2026-12-01', 0, 1, 'abc');", "+ /n/2026-12-22-2230/stock/AAPL",
    "Error: near 'x': syntax error at INSERT INTO people", "", "https://dash.cloudflare.com/0123abcd/workers/subdomain",
  ]) assert.equal(told(line), null, line);
});

test("the tables come before the code, and past days before the night, which carries its name", () => {
  const said = (of: ReturnType<typeof steps>) => of.map(({ args }) => args.join(" "));
  assert.deepEqual(said(steps("code", "abc 1.1")), ["d1 migrations apply DB --remote", "d1 migrations apply PAST --remote", "deploy --config wrangler.jsonc --autoconfig=false --message abc 1.1"]);
  assert.deepEqual(said(steps("night", "2026-12-22-2230", "/night/past.sql")), [
    "d1 execute PAST --remote --yes --file /night/past.sql", "deploy --config night/wrangler.jsonc --autoconfig=false --message 2026-12-22-2230",
  ]);
  assert.equal(steps("night", "n").length, 1);
});

/** An upload with a made-up host: what is run, and how it ends. */
async function upload({ fault = null as string | null, breaks = "", before = "old" as string | null, goesOnline = true, meanwhile = "", open = null as string | null } = {}) {
  const ran: string[] = [];
  // The versions that were online, the newest first. `meanwhile` is a change by somebody else, before the upload or after it.
  const online = before === null ? [] : [before];
  const end = await send({ what: "code", todo: steps("code", "mine"), message: "mine" }, {
    addresses: async () => AT, say: (line) => void ran.push(line), versions: async () => [...online], message: async (_, version) => (version === "new" ? "mine" : null), shut: async () => open, look: async () => fault,
    async run({ args }) {
      ran.push(args.slice(0, 2).join(" "));
      if (args[0] === "deploy" && meanwhile === "before") online.unshift("other");
      if (args[0] === "deploy" && goesOnline) online.unshift("new");
      if (args[0] === "deploy" && meanwhile === "after") online.unshift("other");
      if (args[0] === breaks) throw new Error("it stopped");
    },
  }).then(() => "sent", (err: Error) => err.message);
  return { ran, end };
}
const OLD = "0a1b2c3d-0a1b-4a1b-8a1b-0a1b2c3d4e5f";

test("what is wrong from outside goes back to the version from before, and is an error", async () => {
  assert.deepEqual(await upload(), { ran: ["d1 migrations", "d1 migrations", "deploy --config"], end: "sent" });
  const back = await upload({ fault: "the new page isn't there", before: OLD });
  assert.deepEqual(back.ran.slice(-2), ["Something is wrong: the new page isn't there", `rollback ${OLD}`]);
  assert.match(back.end, /online again/);
  assert.match((await upload({ breaks: "deploy", before: OLD })).ran.at(-1)!, /^rollback/, "it was online before the tool stopped");
});

test("a night isn't sent under a name that is online or was before", async () => {
  const names: Record<string, string | null> = { c: "2026-12-24-f1-0438", b: "2026-12-24-f1-0959", a: null }, said: string[] = [];
  const host = (versions: string[]) => ({
    versions: async () => versions, say: (line: string) => void said.push(line),
    message: async (_: string, version: string) => { if (version === "gone") throw new Error("404"); return names[version] ?? null; },
  });
  await assert.rejects(mustBeNewNight("2026-12-24-f1-0438", host(["c", "b", "a"])), /name is online or was before/);
  await assert.rejects(mustBeNewNight("2026-12-24-f1-0959", host(["c", "", "gone", "b", "b"])), /name is online or was before/);
  assert.equal(said.length, 1);
  await mustBeNewNight("2026-12-24-f1-2026-12-27T095912004Z", host(["c", "b", "a", "gone"]));
  await mustBeNewNight("2026-12-24-f1-0959", host([]));
  await assert.rejects(mustBeNewNight("2026-12-24-f1-1000", host(["gone", "b"])), /404/, "what is online has to be known");
});

test("without anything new online, or anything before, nothing is put back", async () => {
  const early = await upload({ breaks: "d1", before: OLD });
  assert.deepEqual([early.end, early.ran.length], ["Nothing new is online", 2]);
  assert.match((await upload({ breaks: "deploy", goesOnline: false, before: OLD })).end, /Nothing new/);
  assert.match((await upload({ fault: "x", before: null })).end, /no version before/);
});

test("what somebody changed at the host meanwhile is never undone", async () => {
  for (const meanwhile of ["before", "after"]) for (const goesOnline of [true, false]) {
    const { ran, end } = await upload({ fault: "x", before: OLD, meanwhile, goesOnline });
    assert.match(end, /nothing is put back/, `${meanwhile} ${goesOnline}`);
    assert.ok(!ran.some((line) => line.startsWith("rollback")));
  }
});

test("an address that mustn't be there is an error, however well the app looks, and is taken away", async (t) => {
  assert.match((await upload({ open: "it had an address", before: OLD })).end, /online again/);
  let set: object | null = null, missing = 10007;
  const asked: [method: string, url: string, body: unknown][] = [];
  t.mock.method(globalThis, "fetch", async (url: string, { method = "GET", body }: { method?: string; body?: string } = {}) => {
    asked.push([method, url.replace(/.*\/workers\//, ""), body && JSON.parse(body)]);
    return set ? Response.json({ result: set }) : Response.json({ errors: [{ code: missing }] }, { status: 404 });
  });
  const closed = async (what: "code" | "night", now: object | null) => { set = now; asked.length = 0; const said = await shut(what); return { said, sent: asked.find(([method]) => method === "POST") }; };
  const night = "scripts/stock-desk-night/subdomain", code = "scripts/stock-desk/subdomain";
  assert.deepEqual(await closed("night", null), { said: null, sent: undefined });
  missing = 7003;
  await assert.rejects(closed("night", null), /404/, "another 404 isn't a Worker that isn't there");
  assert.deepEqual(await closed("night", { enabled: false, previews_enabled: false }), { said: null, sent: undefined });
  assert.deepEqual(await closed("code", { enabled: true, previews_enabled: false }), { said: null, sent: undefined });
  for (const now of [{ enabled: true, previews_enabled: false }, { enabled: false, previews_enabled: true }, {}]) {
    const { said, sent } = await closed("night", now);
    assert.match(said!, /had an address/);
    assert.deepEqual(sent, ["POST", night, { enabled: false, previews_enabled: false }]);
  }
  assert.deepEqual((await closed("code", { enabled: true, previews_enabled: true })).sent, ["POST", code, { enabled: true, previews_enabled: false }]);
});

test("the code waits for a night that it can read", () => {
  assert.match(waitsFor(null)!, /first night/);
  assert.deepEqual(["2026-12-22-2230", `2026-12-22-f${FORM}-2230`].map(waitsFor), [null, null]);
  assert.match(waitsFor(`2026-12-22-f${FORM + 1}-2230`)!, /another form/);
});

/** The app as a stranger finds it when all is well, but for what is given. */
const world = (other: Record<string, { status: number; location?: string; text?: string } | null> = {}) => async (address: string, origin?: string) => {
  const url = origin ? `POST ${address}` : address;
  const google = `https://accounts.google.com/o?redirect_uri=${encodeURIComponent(`${AT.app}/auth/back`)}`;
  const usual: Record<string, { status: number; location?: string; text?: string }> = {
    [`${AT.app}/`]: { status: 200, text: '<script src="/sign-in.js">' }, [`${AT.app}/main.js`]: { status: 200, text: "new" }, [`${AT.app}/auth/start`]: { status: 303, location: google },
    ...Object.fromEntries(["/n/current", "/api/own", "/api/history/AAPL"].map((path) => [AT.app + path, { status: 401 }])),
    [`${AT.app}/report`]: { status: 404 }, [`POST ${AT.app}/report`]: { status: 403 },
  };
  const found = url in other ? other[url] : usual[url] ?? null;
  return found ? { location: "", text: "", ...found } : null;
};

test("the look from outside finds each thing that mustn't be, and never says the address", async () => {
  assert.equal(await lookOnce(AT, "new", world()), null);
  const wrong: [Parameters<typeof world>[0], RegExp][] = [
    [{ [`${AT.night}/n/current`]: { status: 200 } }, /open to everybody/],
    [{ [`${AT.app}/`]: null }, /no page for signing in \(no answer\)/],
    [{ [`${AT.app}/`]: { status: 200, text: "Hello World" } }, /no page for signing in/],
    [{ [`${AT.app}/main.js`]: { status: 200, text: "old" } }, /new page isn't there/],
    [{ [`${AT.app}/auth/start`]: { status: 303, location: "https://accounts.google.com/o?redirect_uri=https%3A%2F%2Fother.example%2Fauth%2Fback" } }, /Google and back/],
    [{ [`${AT.app}/api/history/AAPL`]: { status: 200 } }, /isn't refused at \/api\/history\/AAPL \(200\)/],
    [{ [`POST ${AT.app}/report`]: { status: 400 } }, /another website isn't refused at \/report \(400\)/],
    [{ [`${AT.app}/report`]: { status: 200 } }, /\/report can be read \(200\)/],
  ];
  for (const [other, says] of wrong) {
    const fault = await lookOnce(AT, "new", world(other));
    assert.match(fault!, says);
    assert.doesNotMatch(fault!, /somebody|workers\.dev/);
  }
});

test("what takes some seconds to be everywhere is waited for", async () => {
  let n = 0;
  const late = (url: string, origin?: string) => world(++n < 9 ? { [`${AT.app}/main.js`]: { status: 200, text: "old" } } : {})(url, origin);
  assert.equal(await faultOf(AT, "new", { from: late, wait: 0 }), null);
  assert.match((await faultOf(AT, "newer", { from: world(), wait: 0 }))!, /new page/);
});

test("a night is due until the last session's is online", () => {
  const night = Date.parse("2026-12-23T03:45:00Z");
  assert.deepEqual([null, "2026-12-21-2230", "2026-12-22-2230", `2026-12-22-f${FORM}-2230`, `2026-12-22-f${FORM + 1}-2230`, `2026-12-22-f${FORM}-2230-early`].map((online) => isDue(online, night)), [true, true, false, false, true, true]);
  // One made in the evening is made once more in the morning, if that is over before trading begins.
  const again = `2026-12-22-f${FORM}-0412-again`;
  assert.deepEqual(["2026-12-23T04:30:00Z", "2026-12-23T09:43:00Z", "2026-12-23T13:00:00Z"].map((at) => isDue(again, Date.parse(at))), [false, true, false]);
});

test("an early night has its place only while none of the session is online, and never where the form changes", () => {
  const evening = Date.parse("2026-12-24T19:20:00Z");
  const names = [null, `2026-12-23-f${FORM}-0159`, `2026-12-23-f${FORM}-2230-early`, `2026-12-23-f${FORM + 1}-0159`, `2026-12-24-f${FORM}-1940-early`, `2026-12-24-f${FORM}-2210`, `2026-12-24-f${FORM}-2210-again`];
  assert.deepEqual(names.map((online) => isEarlyDue(online, evening)), [false, true, true, false, false, false, false]);
  // Before the short day is final, the last session is the one before.
  assert.equal(isEarlyDue(`2026-12-23-f${FORM}-0159`, Date.parse("2026-12-24T18:50:00Z")), false);
});

const named = (day: string, ending = "") => `${day}-f${FORM}-2107${ending}`;

test("the first round has its place soon after the bell, and only over a night of a day before", () => {
  // An ordinary day closes at 21:00 UTC, the 24th at 18:00.
  const old = named("2026-12-22"), at = (time: string, what: "begin" | "send" = "begin", online: string | null = old) => isFirstDue(online, Date.parse(`2026-12-23T${time}:00Z`), what);
  assert.deepEqual(["20:59", "21:04", "21:05", "21:24", "21:25", "21:59"].map((time) => at(time)), [false, false, true, true, false, false]);
  assert.deepEqual([at("21:59", "send"), at("22:00", "send")], [true, false]);
  assert.deepEqual([null, named("2026-12-23", "-first"), named("2026-12-23", "-early"), named("2026-12-23"), `2026-12-22-f${FORM + 1}-0159`, named("2026-12-22", "-again")].map((online) => at("21:06", "begin", online)), [false, false, false, false, false, true]);
  const short = (time: string) => isFirstDue(named("2026-12-23"), Date.parse(`2026-12-24T${time}:00Z`), "begin");
  assert.deepEqual(["18:04", "18:05", "18:24", "18:25", "21:05"].map(short), [false, true, true, false, false]);
  assert.equal(isFirstDue(named("2026-12-24"), Date.parse("2026-12-25T21:06:00Z"), "begin"), false, "a day without trading");
});

test("the first round counts as none of the evening's own, and nothing of the day before goes over it", () => {
  const first = named("2026-12-24", "-first"), hour = Date.parse("2026-12-24T18:30:00Z"), evening = Date.parse("2026-12-24T19:17:00Z");
  assert.deepEqual([isDue(first, evening), isEarlyDue(first, evening)], [true, true]);
  // Before the day is final, the last session is the one before.
  assert.deepEqual([isDue(first, hour), isEarlyDue(first, hour)], [false, false]);
  assert.equal(isDue(named("2026-12-23"), evening), true);
});

test("the first round holds nobody up: it's over before the evening's own begins, leaves nothing for the history and ends well", () => {
  const [{ head, steps: its, all }] = holding("first.yml") as [ReturnType<typeof holding>[number]], step = (name: string) => its.find((one) => one.startsWith(`name: ${name}\n`))!;
  assert.match(head, /\n {4}continue-on-error: \$\{\{ inputs\.what != 'rehearse' \}\}\n/);
  assert.match(head, /timeout-minutes: \$\{\{ inputs\.what == 'measure' && 350 \|\| 50 \}\}/);
  assert.match(step("Make the first round"), /timeout-minutes: 40\n/);
  assert.doesNotMatch(all, /history\.ts write/);
  assert.match(step("Look once more"), /if: \$\{\{ inputs\.what == 'send' && .*night-due\.ts first-sent\n/s);
  assert.match(step("Send"), /if: steps\.still\.outputs\.due == 'true'\n/);
  assert.equal(all.split("upload.ts").length, 2, "the measuring and the rehearsal send nothing");
  assert.match(all, /night-due\.ts \$\{\{ inputs\.what == 'rehearse' && 'rehearsal' \|\| 'first' \}\}\n/);
});

test("the whole night comes also where the early one failed, and without the history where the way with it did", () => {
  const [early, night] = holding("daily.yml") as [ReturnType<typeof holding>[number], ReturnType<typeof holding>[number]];
  const step = (job: typeof early, name: string) => job.steps.find((one) => one.startsWith(`name: ${name}\n`))!;
  assert.doesNotMatch(early.head, /needs:/);
  assert.match(night.head, /\n {4}needs: \[build, early\]\n {4}if: .*!cancelled\(\) && needs\.build\.result == 'success'\n/);
  // One group, so the history is read by nobody while another adds to it.
  for (const { head } of [early, night]) assert.match(head, /group: upload-night\n/);
  assert.match(step(early, "Make the early night"), /if: steps\.history\.outputs\.there == 'true'\n/);
  assert.ok(early.steps.findIndex((s) => s.startsWith("name: Send\n")) === early.steps.findIndex((s) => s.startsWith("name: Look once more\n")) + 1);
  assert.match(step(early, "Send"), /if: steps\.still\.outputs\.due == 'true'\n/);
  assert.match(step(night, "Make the night with it"), /if: steps\.yahoo\.outputs\.there == 'true'\n {8}continue-on-error: true\n/);
  // What each step may take leaves the other way its time, and no job reaches its own limit.
  const minutes = (text: string) => [...(/timeout-minutes: (.+)/.exec(text)?.[1] ?? "").matchAll(/\b\d+\b/g)].map(([n]) => Number(n));
  assert.ok(minutes(early.head)[0]! >= minutes(step(early, "Make the early night"))[0]! + 20);
  assert.ok(minutes(night.head)[0]! >= Math.max(...minutes(step(night, "Make the night with it"))) + 180);
  // A day built once more by hand has its night sent once more, and never an early one.
  assert.match(step(night, "Look which night is online"), /FORCE: \$\{\{ inputs\.force \|\| false \}\}\n/);
  assert.ok(!early.all.includes("FORCE"));
  // Somebody hears of it, once the night is sent.
  assert.match(step(night, "Say that the history couldn't be used"), /steps\.kept\.outcome != 'success'\n.*exit 1/);
  assert.ok(night.steps.findIndex((s) => s.startsWith("name: Say that")) > night.steps.findIndex((s) => s.startsWith("name: Send\n")));
  assert.match(step(night, "Make the night without the history"), /if: steps\.yahoo\.outputs\.there == 'true' && steps\.kept\.outcome != 'success'\n/);
  assert.match(step(night, "Send"), /if: steps\.yahoo\.outputs\.there == 'true'\n[^]*'kept' \|\| 'alone'/);
});

test("the version before, or one named in full, is put back, and nothing else gets into the command", () => {
  assert.deepEqual(putBack("").args, ["rollback", "--config", "wrangler.jsonc", "--yes", "--message", "Put back"]);
  assert.equal(putBack(OLD, "night/wrangler.jsonc").args.slice(1, 4).join(" "), `${OLD} --config night/wrangler.jsonc`);
  for (const wrong of ["--name=other", "latest", "0a1b2c3d", `${OLD} --x`]) assert.throws(() => putBack(wrong), /36 letters/, wrong);
  assert.equal(told("Worker Version 0a1b2c3d has been deployed to 100% of traffic."), putBack("").must);
});

/** The jobs of a workflow that get the host's key, each with its steps. */
function holding(file: string) {
  const text = workflow(file), jobs = text.slice(text.indexOf("\njobs:\n") + 6).split(/\n(?= {2}[\w-]+:\n)/).filter((job) => job.includes("environment: host"));
  return jobs.map((all) => {
    const [head, ...steps] = all.split("\n      - ");
    return { text, head: head!, steps, all };
  });
}

test("the host's key: on main only, behind the environment, and only for our own scripts", () => {
  const having = readdirSync(".github/workflows").filter((file) => /CLOUDFLARE|environment: host/.test(workflow(file)));
  assert.deepEqual(having, ["daily.yml", "evening.yml", "first.yml", "history.yml", "online.yml", "put-back.yml", "upload.yml"]);
  assert.deepEqual(having.map((file) => holding(file).length), [2, 1, 1, 1, 1, 1, 1]);
  for (const file of having) for (const { text, head, steps: its, all } of holding(file)) {
    assert.doesNotMatch(text, /pull_request|workflow_run/, file);
    assert.match(head, /\n {4}if: github\.ref == 'refs\/heads\/main'(?: && !cancelled\(\) && needs\.build\.result == 'success')?\n/, file);
    assert.match(`${text.slice(0, text.indexOf("\njobs:"))}\n${head}\n`, /concurrency:\n(?: +#.*\n)* +group: (?:upload-(?:night|code|\$\{\{ inputs\.what \}\})|\$\{\{ inputs\.what == 'send' && 'upload-night' \|\| 'try-first' \}\})\n +queue: max\n/, file);
    assert.equal(text.split("secrets.CLOUDFLARE").length, holding(file).reduce((sum, job) => sum + job.all.split("secrets.CLOUDFLARE").length - 1, 1), "in no other job");
    for (const step of its.filter((one) => one.includes("secrets."))) assert.match(step, /\n {8}run: node scripts\/(history|night-due|put-back|upload)\.ts\b/, file);
    // The trial and the measuring of the short way only read: a script of ours comes last there, without the key.
    assert.match(its.at(-1)!, /^(evening|first)\.yml$/.test(file) ? /\n {8}run: node scripts\/(same-night|rounds)\.ts\b/ : /secrets\.CLOUDFLARE_API_TOKEN/, "nothing runs after it");
    assert.doesNotMatch(all, /artifact@|actions\/cache|cache:|SEC_CONTACT|contents: write/);
    assert.ok([...all.matchAll(/uses: (\S+)/g)].every(([, used]) => /@[\da-f]{40}$/.test(used!)), "a version's name can be given to other code");
    assert.ok(its.filter((step) => /npm (ci|i)\b/.test(step)).every((step) => step.includes("--ignore-scripts")));
  }
});

test("main goes online only after its own checks, in the same run", () => {
  const [{ text, head }] = holding("online.yml") as [ReturnType<typeof holding>[number]];
  assert.match(text, /\non:\n {2}push:\n {4}branches: \[main\]\n(?: +#.*\n)* {2}workflow_dispatch:\npermissions:\n {2}contents: read\n/);
  assert.match(text, /\n {2}check:\n {4}uses: \.\/\.github\/workflows\/ci\.yml\n/);
  assert.match(head, /\n {4}needs: check\n/);
});
