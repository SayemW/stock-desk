import assert from "node:assert/strict";
import { test } from "node:test";
import { barFor, parseDrawings } from "../src/shared/drawings.ts";

test("only sound drawings are read back", () => {
  const line = { kind: "line", from: { time: "2026-01-05", price: 10 }, to: { time: "2026-02-05", price: 12 } };
  const level = { kind: "level", price: 11 };
  const bad = [null, 3, { kind: "level", price: -1 }, { kind: "level", price: "4" }, { kind: "line", from: line.from }, { kind: "circle" }];
  assert.deepEqual(parseDrawings(JSON.stringify([line, ...bad, level])), [line, level]);
  for (const text of [null, "{broken", "{}", "null"]) assert.deepEqual(parseDrawings(text), []);
});

test("a day is drawn on the week or month that holds it", () => {
  const weeks = ["2026-01-02", "2026-01-09", "2026-01-16"];
  assert.equal(barFor(weeks, "2026-01-07"), "2026-01-09");
  assert.equal(barFor(weeks, "2026-01-09"), "2026-01-09");
  assert.equal(barFor(weeks, "2025-12-01"), null);
  assert.equal(barFor(weeks, "2026-02-01"), null);
  assert.equal(barFor([], "2026-01-07"), null);
});
