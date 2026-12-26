import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import type { Env } from "../src/functions/app.ts";
import { startBuild, startFirst } from "../src/functions/build-start.ts";

const KEY = "the-key";
/** Tuesday 22 December 2026, 22:17 UTC: an hour and a quarter after the close. */
const EVENING = Date.parse("2026-12-22T22:17:00Z");
const ago = (minutes: number, status: string, conclusion: string | null = null) => ({ status, conclusion, created_at: new Date(EVENING - minutes * 60_000).toISOString() });

/** A host with this night online, and a GitHub with these runs. */
async function start({ night = "2026-12-21-f1-2230", runs = [], key = KEY, now = EVENING, had = 200, answer = 204 }: { night?: string | null; runs?: object[]; key?: string; now?: number; had?: number; answer?: number | Error } = {}) {
  const asked: { address: string; init: RequestInit }[] = [];
  const NIGHT = { fetch: async () => new Response(night, { status: night === null ? 500 : 200 }) };
  const said = await startBuild({ NIGHT, ADDRESS: "https://desk.example.com", GITHUB_START: key } as unknown as Env, now, async (address, init) => {
    asked.push({ address, init });
    if (init.method !== "POST") return Response.json({ workflow_runs: runs, message: KEY }, { status: had });
    if (answer instanceof Error) throw answer;
    return new Response(answer === 204 ? null : `Bad ${KEY}`, { status: answer });
  });
  return { said, asked, started: asked.filter((a) => a.init.method === "POST").length };
}

test("the build is started where the last session isn't online: this workflow alone, on main", async () => {
  const { said, asked } = await start();
  assert.equal(said, "The build's start: 204");
  const { address, init } = asked.at(-1)!;
  assert.equal(address, "https://api.github.com/repos/SayemW/stock-desk/actions/workflows/daily.yml/dispatches");
  assert.deepEqual([init.body, init.redirect, new Headers(init.headers).get("authorization")], ['{"ref":"main"}', "manual", `Bearer ${KEY}`]);
  assert.equal((await start({ night: null })).started, 1, "a night that can't be read counts as missing");
  assert.equal((await start({ night: "2026-12-22-f99-2230" })).started, 1, "of a form that this code can't read");
});

test("nothing is asked of GitHub while the last session is online, on a weekend and a holiday too", async () => {
  for (const [night, now] of [["2026-12-22-f1-2230", EVENING], ["2026-12-21-2230", EVENING - 80 * 60_000], ["2026-12-18-f1-2230", Date.parse("2026-12-20T22:17:00Z")], ["2026-12-24-f1-1930", Date.parse("2026-12-25T22:17:00Z")]] as const) {
    assert.deepEqual(await start({ night, now }), { said: null, asked: [], started: 0 }, night);
  }
});

test("a night made in the evening is made once more in the morning, and only then", async () => {
  const at = (time: string, night = "2026-12-22-f1-2315-again") => start({ night, now: Date.parse(`2026-12-23T${time}Z`) }).then((it) => it.started);
  assert.deepEqual([await at("00:17:00"), await at("06:17:00"), await at("09:17:00"), await at("15:17:00")], [0, 0, 1, 0]);
  assert.equal(await at("12:17:00", "2026-12-22-f1-1015"), 0, "the second making has no such ending");
  // The night of a Friday is made once more on the Saturday, and that of the day before a holiday on the holiday.
  for (const [night, morning] of [["2026-12-18-f1-0125-again", "2026-12-19T09:17:00Z"], ["2026-12-24-f1-2108-again", "2026-12-25T09:17:00Z"]] as const) assert.equal((await start({ night, now: Date.parse(morning) })).started, 1, night);
});

test("it starts as soon as a day is final: on a half day, in summer and in winter, and never while one is traded", async () => {
  const at = (now: string, night: string) => start({ night, now: Date.parse(now) }).then((it) => it.started);
  // Trading ends at 18:00 UTC on 24 December, at 20:00 in summer and at 21:00 in winter. The day is final an hour later.
  for (const [night, early, final] of [
    ["2026-12-23-f1-2230", "2026-12-24T18:57:00Z", "2026-12-24T19:17:00Z"], ["2026-07-01-f1-2130", "2026-07-02T20:57:00Z", "2026-07-02T21:17:00Z"],
    ["2026-12-21-f1-2230", "2026-12-22T21:57:00Z", "2026-12-22T22:17:00Z"],
  ] as const) assert.deepEqual([await at(early, night), await at(final, night)], [0, 1], final);
  // The night before is missing: made up for before the opening, not during trading.
  assert.deepEqual([await at("2026-12-22T12:17:00Z", "2026-12-18-f1-2230"), await at("2026-12-22T18:17:00Z", "2026-12-18-f1-2230")], [1, 0]);
  assert.equal(await at("2026-12-26T18:17:00Z", "2026-12-23-f1-2230"), 1, "on a Saturday nothing is traded");
});

test("a build under way is enough, and so is one tried within the hour; one that hangs isn't", async () => {
  assert.equal((await start({ runs: [ago(100, "in_progress")] })).started, 0);
  assert.equal((await start({ runs: [ago(20, "completed", "failure")] })).started, 0);
  assert.equal((await start({ runs: [ago(60, "completed", "failure")] })).started, 1);
  // Ended well, and still no night: Yahoo lacked the day.
  assert.deepEqual([(await start({ runs: [ago(20, "completed", "success")] })).started, (await start({ runs: [ago(5, "completed", "success")] })).started], [1, 0]);
  assert.equal((await start({ runs: [ago(24 * 60, "waiting")] })).started, 1);
  assert.equal((await start({ had: 500, runs: [ago(1, "queued")] })).started, 1, "one too many does no harm");
});

test("without the key, or with one that isn't taken, it says so in words of ours and nothing fails", async () => {
  assert.deepEqual(await start({ key: "" }), { said: "The build's start: GITHUB_START isn't set", asked: [], started: 0 });
  assert.equal((await start({ had: 401, answer: 401 })).said, "The build's start: 401");
  assert.equal((await start({ answer: new TypeError(KEY) })).said, "The build's start: TypeError");
});

test("the build has no timer of its own, or GitHub would switch it off with them", () => {
  const read = (file: string) => readFileSync(`.github/workflows/${file}`, "utf8");
  assert.doesNotMatch(read("daily.yml"), /schedule:|cron:/);
  assert.match(read("daily.yml"), /\n {2}workflow_dispatch:/);
  assert.match(read("daily-timer.yml"), /cron:[^]*gh workflow run daily\.yml --ref main/);
});

/** As `start`, for the first round at `now` (UTC), over the night of the session before. */
async function first(now: string, { night = "2026-12-22-f1-2230", runs = [], key = KEY, answer = 204 }: { night?: string | null; runs?: object[]; key?: string; answer?: number } = {}) {
  const asked: { address: string; init: RequestInit }[] = [];
  let looked = 0;
  const NIGHT = { fetch: async () => (looked++, new Response(night, { status: night === null ? 500 : 200 })) };
  const said = await startFirst({ NIGHT, ADDRESS: "https://desk.example.com", GITHUB_START: key } as unknown as Env, Date.parse(`${now}Z`), async (address, init) => {
    asked.push({ address, init });
    return init.method === "POST" ? new Response(null, { status: answer }) : Response.json({ workflow_runs: runs });
  });
  const bodies = asked.filter((a) => a.init.method === "POST").map((a) => a.init.body);
  return { said, asked, looked, bodies, started: bodies.filter((b) => b === '{"ref":"main"}').length, measured: bodies.filter((b) => b === '{"ref":"main","inputs":{"what":"measure"}}').length };
}
const minute = (from: string, i: number) => new Date(Date.parse(`${from}Z`) + i * 60_000).toISOString().slice(0, 16);

test("the first round is started minutes after the bell, on ordinary days, short ones and in summer, and GitHub is asked for that workflow alone", async () => {
  for (const [bell, night] of [["2026-12-23T21:00", "2026-12-22-f1-2230"], ["2026-12-24T18:00", "2026-12-23-f1-0700"], ["2026-07-02T20:00", "2026-07-01-f1-2130"], ["2026-12-28T21:00", "2026-12-24-f1-2130"]] as const) {
    const at = [];
    for (let i = -10; i < 90; i++) if ((await first(minute(bell, i), { night })).started) at.push(i);
    assert.deepEqual(at, [5, 9, 13, 17, 21], bell);
  }
  const { said, asked, bodies } = await first("2026-12-23T21:05");
  assert.equal(said, "The first round's start: 204; Its measuring: 204");
  assert.ok(asked.every(({ address }) => address.startsWith("https://api.github.com/repos/SayemW/stock-desk/actions/workflows/first.yml/")));
  assert.deepEqual(bodies, ['{"ref":"main"}', '{"ref":"main","inputs":{"what":"measure"}}'], "the round before its measuring");
});

test("on a day without trading, or once a night of the session is online, nobody is asked", async () => {
  for (const day of ["2026-12-25", "2026-12-26", "2026-12-27"]) for (let i = 0; i < 24 * 60; i++) {
    const { looked, asked } = await first(minute(`${day}T00:00`, i), { night: "2026-12-23-f1-0700" });
    assert.deepEqual([looked, asked.length], [0, 0], day);
  }
  for (const night of ["2026-12-23-f1-2112-first", "2026-12-23-f1-2215-early", "2026-12-23-f1-0159", "2026-12-22-f99-2230", null]) assert.equal((await first("2026-12-23T21:09", { night })).asked.length, 0, String(night));
});

test("one that is under way isn't started twice; one that ended without a night is, and a measuring doesn't count", async () => {
  const run = (status: string, title = "First round, send", at = "2026-12-23T21:05:10Z") => ({ status, conclusion: status === "completed" ? "success" : null, created_at: at, display_title: title });
  const started = async (runs: object[]) => (await first("2026-12-23T21:09", { runs })).started;
  assert.deepEqual([await started([run("in_progress")]), await started([run("queued")]), await started([run("completed")])], [0, 0, 1]);
  assert.equal(await started([run("in_progress", "First round, measure")]), 1);
  const measured = async (runs: object[]) => (await first("2026-12-23T21:09", { runs })).measured;
  assert.deepEqual([await measured([run("completed", "First round, measure")]), await measured([run("in_progress")]), await measured([run("completed", "First round, measure", "2026-12-22T21:05:10Z")])], [0, 1, 1], "once a session");
  assert.equal(await started([run("in_progress", undefined, "2026-12-22T21:05:10Z")]), 1, "one that hangs since the day before");
  // The workflow's own name for it.
  assert.match(readFileSync(".github/workflows/first.yml", "utf8"), /\nrun-name: First round, \$\{\{ inputs\.what \|\| 'send' \}\}\n/);
  assert.equal((await first("2026-12-23T21:05", { key: "" })).said, "The first round's start: GITHUB_START isn't set");
  assert.equal((await first("2026-12-23T21:05", { answer: 403 })).said, "The first round's start: 403; Its measuring: 403");
});

test("the first round never puts off the evening's build: with it online the build starts at its own time", async () => {
  for (const [night, now] of [["2026-12-24-f1-1820-first", "2026-12-24T19:17:00Z"], ["2026-12-22-f1-2120-first", "2026-12-22T22:17:00Z"]] as const) {
    const { asked, started } = await start({ night, now: Date.parse(now) });
    assert.equal(started, 1);
    assert.ok(asked.every(({ address }) => address.includes("/daily.yml/")));
  }
});
