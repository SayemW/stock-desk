// When the data of an evening under way can be expected: from GitHub's jobs into the host's database, and into the answer's header.
import assert from "node:assert/strict";
import { test } from "node:test";
import type { Env } from "../src/functions/app.ts";
import { startBuild } from "../src/functions/build-start.ts";
import { expectedOf, makeExpected, type Job } from "../src/functions/evening.ts";
import { testD1 } from "./d1.ts";

const at = (time: string) => Date.parse(`2026-12-24T${time}:00Z`);
const job = (name: string, from: string | null, to: string | null = null, conclusion = "success"): Job => ({
  name, status: to ? "completed" : from ? "in_progress" : "queued", conclusion: to && conclusion, started_at: from && new Date(at(from)).toISOString(), completed_at: to && new Date(at(to)).toISOString(),
});
const said = (jobs: Job[], now: string) => {
  const { ratings, figures } = expectedOf(jobs, at(now)), clock = (ms: number | null) => ms && new Date(ms).toISOString().slice(11, 16);
  return [clock(ratings), clock(figures)];
};

test("the time follows the part that is under way", () => {
  const build = job("build", "19:18");
  assert.deepEqual(said([build, job("early", "19:18")], "19:20"), ["19:53", "21:13"]);
  assert.deepEqual(said([build, job("early", "19:18", "19:50")], "19:57"), [null, "21:13"], "the ratings are there");
  // The build took longer, and the night began later.
  const late = [job("build", "19:18", "21:40"), job("early", "19:18", "19:50")];
  assert.deepEqual(said([...late, job("night", null)], "21:45"), [null, "21:55"]);
  assert.deepEqual(said([...late, job("night", "21:50")], "21:57"), [null, "22:05"]);
});

test("without an early night both come at once, and later, as the prices are fetched the long way", () => {
  for (const early of [[], [job("early", "19:18", "19:19")], [job("early", "19:18", "19:40", "failure")]]) assert.deepEqual(said([job("build", "19:18"), ...early], "19:57"), ["22:13", "22:13"]);
});

test("where nobody can know there's no time", () => {
  assert.deepEqual(said([job("build", "19:18", "20:00", "failure")], "20:17"), [null, null]);
  assert.deepEqual(said([job("build", "19:18")], "23:17"), [null, null], "it takes longer than ever");
  assert.deepEqual(said([job("build", "19:18", "21:00"), job("night", "21:00", "21:40", "failure")], "21:57"), [null, null]);
  assert.deepEqual(said([], "19:18"), [null, null]);
});

test("the clock keeps it, once a look, and the answer about the night carries it", async () => {
  const { d1: DB } = testD1(), asked: string[] = [], NIGHT = { fetch: async () => new Response("2026-12-23-f1-0115") };
  const look = (now: string, jobs: object) => startBuild({ DB, NIGHT, ADDRESS: "https://desk.example.com", GITHUB_START: "the-key" } as unknown as Env, at(now), async (address) => {
    asked.push(address.replace(/.*\/actions/, ""));
    return Response.json(address.includes("/jobs") ? jobs : { workflow_runs: [{ id: 7, status: "in_progress", conclusion: null, created_at: "2026-12-24T19:17:00Z" }] });
  });
  assert.equal(await makeExpected({ DB })(at("19:18")), null, "nothing is known yet");
  assert.equal(await look("19:37", { jobs: [job("build", "19:18"), job("early", "19:18")] }), null);
  assert.deepEqual(asked, ["/workflows/daily.yml/runs?branch=main&per_page=5", "/runs/7/jobs?per_page=20"]);
  const expected = makeExpected({ DB });
  assert.equal(await expected(at("19:38")), `2026-12-24 ${at("19:53")} ${at("21:13")}`);
  assert.equal(await makeExpected({ DB })(at("19:57")), `2026-12-24 - ${at("21:13")}`);
  assert.equal(await makeExpected({ DB })(at("21:20")), null, "a time that has passed isn't said");
  // An answer that can't be read keeps nothing from going on, and says nothing of what was in it.
  assert.equal(await look("19:57", { message: "the-key" }), "When the evening's data can be expected: TypeError");
  assert.match((await makeExpected({ DB })(at("20:00")))!, /^2026-12-24 - /);
});

test("a build by hand of a session that's online already announces nothing", async () => {
  const { d1: DB } = testD1(), asked: string[] = [], NIGHT = { fetch: async () => new Response("2026-12-24-f1-2115") };
  const env = { DB, NIGHT, ADDRESS: "https://desk.example.com", GITHUB_START: "the-key" } as unknown as Env;
  assert.equal(await startBuild(env, at("22:17"), async (address) => { asked.push(address); return Response.json({}); }), null);
  assert.deepEqual([asked, await makeExpected({ DB })(at("22:18"))], [[], null]);
});

test("without its table the night's name is answered all the same", async () => {
  assert.equal(await makeExpected({ DB: { prepare: () => { throw new Error("no such table"); } } as never })(at("19:38")), null);
});
