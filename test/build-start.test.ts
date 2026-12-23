import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import type { Env } from "../src/functions/app.ts";
import { startBuild } from "../src/functions/build-start.ts";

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

test("a night whose jump was unexplained is made once more in the morning, and only then", async () => {
  const at = (time: string, night = "2026-12-22-f1-2315-again") => start({ night, now: Date.parse(`2026-12-23T${time}Z`) }).then((it) => it.started);
  assert.deepEqual([await at("00:17:00"), await at("06:17:00"), await at("09:17:00"), await at("15:17:00")], [0, 0, 1, 0]);
  assert.equal(await at("12:17:00", "2026-12-22-f1-1015"), 0, "the second making has no such ending");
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
