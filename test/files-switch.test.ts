import assert from "node:assert/strict";
import { test } from "node:test";
import { shortTable } from "../src/shared/files.ts";
import type { Scores } from "../src/web/desk.ts";
import { isNear } from "../src/web/data-line.ts";
import { lookOftenWhile, makeFiles } from "../src/web/files.ts";
import { Refused } from "../src/web/own.ts";

const MINUTE = 60_000;
const table = (day: string, columns: Record<string, unknown[]>) => shortTable({ asOf: day, updated: `${day}T22:30:00.000Z`, symbols: ["AAA"], names: ["A Inc."], columns: columns as Record<string, number[]> });
const night = (day: string, combined: number) => ({
  first: table(day, { priceDay: [day], combined: [combined], strength12: [90], earnings: [80], price: [1] }),
  "stock/AAA": { measured: { priceDay: day, name: "A Inc.", values: { netMargin: combined } } },
  table: table(day, { beforeDay: [null], netMargin: [combined] }),
});

/** Our address with the night that is the newest, or none, and a browser that may hold one from before. */
function host(current: string | null, held: string | null = null) {
  const nights: Record<string, Record<string, unknown>> = { one: night("2026-12-21", 70), two: night("2026-12-22", 75), "home-1": night("2026-12-21", 60), "home-2": night("2026-12-22", 65), "2026-12-23-f99-2230": night("2026-12-23", 80) };
  const asked: string[] = [], state = { current, held, nights, down: false, time: 0, changes: 0, misfits: 0 };
  const files = makeFiles({
    past: () => Promise.reject(new Error("Nobody asked for a past day")),
    async current() {
      asked.push("current");
      if (state.down) throw new TypeError("no connection");
      return state.current;
    },
    async file(name, file) {
      asked.push(`${name}/${file}`);
      const found = nights[name]?.[file];
      if (!found) throw new Refused(404, "Not found");
      return found;
    },
    held: () => state.held,
    hold: (name) => { state.held = name; },
    misfit: () => { state.misfits++; },
  }, () => { state.changes++; }, () => state.time);
  const combined = async () => (await files<{ scores: (symbol: string) => Scores }>("scores"))!.answer.scores("AAA").combined;
  return { files, asked, state, combined };
}
const settled = () => new Promise((done) => setTimeout(done, 5));

test("where there are no files, the server is asked for everything, and the files again only with how far it is", async () => {
  const { files, asked } = host(null);
  for (const path of ["values/AAA", "status", "watch"]) assert.equal(await files(path), null);
  assert.deepEqual(asked, ["current", "current"]);
});

test("without a connection it isn't settled whether there are files", async () => {
  const { files, state, combined } = host("one");
  state.down = true;
  await assert.rejects(files("status"), /no connection/);
  state.down = false;
  assert.equal(await combined(), 70);
});

test("the night of the last visit answers at once, also without a connection, and a newer one takes its place", async () => {
  const { state, combined, asked } = host("two", "one");
  assert.equal(await combined(), 70);
  await settled();
  assert.deepEqual([await combined(), state.changes, state.held], [75, 1, "two"]);
  assert.equal(asked.filter((name) => name === "current").length, 1);

  const away = host("two", "one");
  away.state.down = true;
  assert.equal(await away.combined(), 70);
  await settled();
  assert.deepEqual([await away.combined(), away.state.changes], [70, 0]);
});

test("a new night is looked for after half an hour, and only while someone is looking", async () => {
  const { files, asked, state, combined } = host("one");
  assert.equal(await combined(), 70);
  state.current = "two";
  state.time = 29 * MINUTE;
  await files("status");
  state.time = 31 * MINUTE;
  await files("status", undefined, { seen: false });
  await settled();
  assert.deepEqual([await combined(), asked], [70, ["current", "one/first"]]);
  await files("status");
  await settled();
  assert.deepEqual([await combined(), state.changes], [75, 1]);
});

test("a night that isn't whole doesn't take the place of the one before", async () => {
  const { files, state, combined } = host("one");
  await combined();
  delete state.nights.two!.table;
  state.current = "two";
  state.time = 31 * MINUTE;
  await files("status");
  await settled();
  assert.deepEqual([await combined(), state.changes, state.held], [70, 0, "one"]);
});

test("where a night's file is gone, the question is answered by the next night", async () => {
  const { files, state, combined } = host("one");
  await combined();
  delete state.nights.one;
  state.current = "two";
  const found = await files<{ values: Record<string, unknown> }>("values/AAA");
  assert.equal(found!.answer.values.netMargin, 75);
});

test("where a night is gone that this browser kept only in part, the next one answers", async () => {
  const { files, state } = host("two", "one");
  delete state.nights.one;
  assert.equal((await files<{ values: Record<string, unknown> }>("values/AAA"))!.answer.values.netMargin, 75);
  assert.equal(state.held, "two");
});

test("where the files are gone, the server is asked again", async () => {
  const { files, asked, state, combined } = host("one");
  await combined();
  state.current = null;
  state.time = 31 * MINUTE;
  await files("status");
  await settled();
  for (const path of ["status", "values/AAA"]) assert.equal(await files(path), null);
  assert.deepEqual([asked, state.changes, state.held], [["current", "one/first", "current", "current"], 1, null]);
});

test("lists, news and live prices are the server's in any case", async () => {
  const { files } = host("one");
  for (const path of ["watch", "live", "news/AAA", "own", "whole/AAA"]) assert.equal(await files(path), null);
});

test("at home the server says how far the data is, and a new set is found with that question", async () => {
  const { files, state, combined } = host(null);
  assert.equal(await files("status"), null);
  for (const [name, rating] of [["home-1", 60], ["home-2", 65]] as const) {
    state.current = name;
    assert.equal(await files("status"), null);
    await settled();
    assert.equal(await combined(), rating);
  }
  assert.equal(state.changes, 1);
});

test("a night of a form that the page can't read isn't taken: it stays with what it has", async () => {
  const NEXT = "2026-12-23-f99-2230", { state, combined, asked } = host(NEXT, "one");
  assert.equal(await combined(), 70);
  await settled();
  assert.deepEqual([await combined(), state.held, state.misfits, state.changes], [70, "one", 1, 0]);
  assert.ok(!asked.some((name) => name.startsWith(`${NEXT}/`)));
});

test("nor is one that the page of another build left in the browser", async () => {
  const { state, combined } = host("two", "2026-12-23-f99-2230");
  assert.deepEqual([await combined(), state.held], [75, "two"]);
});

test("where a night's files are gone before the next one is there, it's looked for again after a minute", async () => {
  const { files, state, combined, asked } = host("one", "one");
  const gone = state.nights.one;
  delete state.nights.one;
  assert.ok(gone);
  await assert.rejects(files("values/AAA"), (error) => error instanceof Refused && error.status === 404);
  state.current = "two";
  const looks = () => asked.filter((name) => name === "current").length, before = looks();
  state.time = 59_000;
  await files("status").catch(() => null);
  state.time = 61_000;
  await files("status").catch(() => null);
  await settled();
  assert.deepEqual([await combined(), state.held, state.changes], [75, "two", 1]);
  assert.ok(looks() > before);
});

test("while a new night may come any minute it's looked for every five, and no longer once it's there", async () => {
  const { files, asked, state, combined } = host("one"), start = Date.parse("2026-12-22T17:26:00-05:00");
  const minute = async (at: number) => { state.time = at * MINUTE; await files("status"); await settled(); };
  // As the top bar has it: the night's day, and the usual time of half past five.
  lookOftenWhile(() => isNear({ day: state.held === "two" ? "2026-12-22" : "2026-12-21", newest: 0, times: { ratings: 86, figures: 93 } }, start + state.time));
  const questions = () => asked.filter((name) => name === "current").length;
  try {
    await combined();
    for (const at of [1, 5, 6, 10]) await minute(at);
    assert.equal(questions(), 3, "at first, and after five and ten minutes");
    state.current = "two";
    await minute(15);
    assert.deepEqual([await combined(), questions()], [75, 4]);
    for (const at of [20, 25, 30, 35, 40, 44]) await minute(at);
    assert.equal(questions(), 4, "it's there");
    await minute(45);
    assert.equal(questions(), 5, "every half hour again");
  } finally {
    lookOftenWhile(() => false);
  }
});
