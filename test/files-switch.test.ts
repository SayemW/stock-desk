import assert from "node:assert/strict";
import { test } from "node:test";
import { shortTable } from "../src/shared/files.ts";
import { makeFiles, type Read } from "../src/web/files.ts";
import { Refused } from "../src/web/own.ts";
import type { Scores } from "../src/web/desk.ts";

const MINUTE = 60_000;
const first = (day: string, combined: number) => shortTable({ asOf: day, updated: `${day}T22:30:00.000Z`, symbols: ["AAA"], names: ["A Inc."], columns: {
  priceDay: [day], combined: [combined], strength12: [90], earnings: [80], industryRating: [null], price: [1],
} });
const nights: Record<string, unknown> = { "/n/one/first": first("2026-12-21", 70), "/n/home-1/first": first("2026-12-21", 60), "/n/home-2/first": first("2026-12-22", 65), "/n/two/first": first("2026-12-22", 75), "/n/one/stock/AAA": { company: { quarters: [], years: [] }, older: null } };

/** Our address, with the night that is the newest, or none. */
function host(night: string | null) {
  const asked: string[] = [], state = { night, down: false, time: 0 };
  const read: Read = async <T>(address: string) => {
    asked.push(address);
    if (state.down) throw new TypeError("no connection");
    const found = address === "/n/current" ? state.night && `${state.night}\n` : nights[address];
    if (!found) throw new Refused(404, "Not found");
    return found as T;
  };
  const files = makeFiles(read, () => state.time);
  const combined = async () => (await files<{ scores: (symbol: string) => Scores }>("scores"))!.answer.scores("AAA").combined;
  return { files, asked, state, combined };
}

test("where there are no files, the server is asked for everything, and the files again only with how far it is", async () => {
  const { files, asked } = host(null);
  for (const path of ["values/AAA", "status", "watch"]) assert.equal(await files(path), null);
  assert.deepEqual(asked, ["/n/current", "/n/current"]);
});

test("without a connection it isn't settled whether there are files", async () => {
  const { files, state, combined } = host("one");
  state.down = true;
  await assert.rejects(files("status"), /no connection/);
  state.down = false;
  assert.equal(await combined(), 70);
});

test("a new night is looked for after half an hour, and only while someone is looking", async () => {
  const { files, asked, state, combined } = host("one");
  assert.equal(await combined(), 70);
  state.night = "two";
  state.time = 29 * MINUTE;
  await files("status");
  state.time = 31 * MINUTE;
  await files("status", undefined, false);
  assert.deepEqual([await combined(), asked], [70, ["/n/current", "/n/one/first"]]);
  // A look that fails leaves everything as it is.
  state.down = true;
  await files("status");
  state.down = false;
  assert.equal(await combined(), 70);
  state.time = 62 * MINUTE;
  await files("status");
  assert.equal(await combined(), 75);
});

test("lists, news, live prices and what a file lacks are the server's to answer", async () => {
  const { files } = host("one");
  // Of this stock the file lacks the older quarters.
  for (const path of ["watch", "live", "news/AAA", "own", "whole/AAA", "financials/AAA"]) assert.equal(await files(path), null);
});

test("where the files are gone, the server is asked again, by the same question", async () => {
  const { files, asked, state, combined } = host("one");
  await combined();
  state.night = null;
  state.time = 31 * MINUTE;
  assert.equal(await files("status"), null);
  assert.equal(await files("values/AAA"), null);
  assert.deepEqual(asked, ["/n/current", "/n/one/first", "/n/current"]);
});

test("at home the server says how far the data is, and a new set is found with that question", async () => {
  const { files, state, combined } = host(null);
  assert.equal(await files("status"), null);
  state.night = "home-1";
  assert.equal(await files("status"), null);
  assert.equal(await combined(), 60);
  state.night = "home-2";
  assert.equal(await files("status"), null);
  assert.equal(await combined(), 65);
});

test("a set that goes while it's being read leaves the question to the server", async () => {
  const { files, state, combined } = host("home-1");
  await combined();
  state.night = null;
  assert.equal(await files("financials/AAA"), null);
});
