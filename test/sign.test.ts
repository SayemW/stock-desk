import assert from "node:assert/strict";
import { test } from "node:test";
import type { Arriving } from "../src/shared/arriving.ts";
import { doneAfter, signOf } from "../src/web/arriving.ts";

const day = "2026-12-22";
const arriving = (what: Arriving["what"], more: Partial<Arriving> = {}): Arriving => ({ what, from: null, minutes: null, again: null, done: 2400, of: 5913, ...more });
const said = (known: Parameters<typeof signOf>[0], isOnline = true) => signOf(known, isOnline)?.text ?? null;

test("each case has its words, and the time only where it's measured", () => {
  assert.equal(said({ arriving: arriving("first", { minutes: 3 }), day }), "Getting prices, about 3 min left");
  assert.equal(said({ arriving: arriving("first"), day }), "Getting prices");
  assert.equal(said({ arriving: arriving("behind", { from: "2026-12-15", minutes: 2 }), day }), "Catching up from 15 Dec, about 2 min left");
  assert.equal(said({ arriving: arriving("offline", { from: day }), day }), "Offline, prices from 22 Dec");
  assert.match(said({ arriving: arriving("refused", { from: day, again: "2026-12-23T19:15:00Z" }), day })!, /^Prices from 22 Dec, trying again at \d+:15 [AP]M$/);
  assert.equal(said({ arriving: arriving("refused"), day: null }), "No prices yet");
});

test("nothing is on its way where only older days still come", () => {
  assert.equal(said({ day }), null);
  assert.equal(said({ arriving: arriving("days", { minutes: 33 }), day: "2026-12-10" }), null);
  assert.equal(said({ day: null }), null);
});

test("without a connection that comes first, and without a day no day is named", () => {
  assert.equal(said({ arriving: arriving("behind"), day }, false), "Offline, prices from 22 Dec");
  assert.equal(said({ day: null }, false), "Offline");
});

test("only the very first prices are told as ready", () => {
  assert.equal(doneAfter("first", null)?.text, "Prices ready");
  for (const before of ["behind", "offline", "refused", "ratings", "done", undefined] as const) assert.equal(doneAfter(before, null), null);
  assert.equal(doneAfter("first", signOf({ day }, false)), null);
});
