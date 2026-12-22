import { ratingReport } from "../src/shared/ratings.ts";
import { test } from "node:test";
import assert from "node:assert/strict";
import { rankSnapshots, relativeStrengthRatings } from "../src/shared/ratings.ts";

const a = { symbol: "A", close: 20, months3: 10, months6: 40, months12: 20 };
const b = { symbol: "B", close: 100, months3: 100, months6: 50, months12: 100 };
const c = { symbol: "C", close: 5, months3: 10, months6: 5, months12: null };

test("orders by returns independently, including losses and ties", () => {
  const ranks = rankSnapshots([b, c, a]);
  assert.deepEqual(ranks.get("A"), { months3: 99, months6: 1, months12: 50 });
  assert.deepEqual(ranks.get("B"), { months3: 50, months6: 99, months12: 50 });
  assert.deepEqual(ranks.get("C"), { months3: 1, months6: 50, months12: null });
});

test("invalid observations and singletons stay unrated", () => {
  const ranks = rankSnapshots([
    a,
    { ...b, close: NaN },
    { ...c, months3: 0, months6: Infinity, months12: -1 },
  ]);
  for (const rating of ranks.values()) assert.deepEqual(Object.values(rating), [null, null, null]);
});

test("ties share positions regardless of input order", () => {
  const d = { ...a, symbol: "D" };
  const ranks = rankSnapshots([a, b, d]);
  assert.equal(ranks.get("A")?.months3, 75);
  assert.deepEqual(ranks, rankSnapshots([d, b, a]));
});

test("rejects double counting", () => {
  assert.throws(() => rankSnapshots([a, a]), /Duplicate/);
});

const calendar = Array.from({ length: 253 }, (_, i) => ({
  time: new Date(Date.UTC(2025, 0, i + 1)).toISOString().slice(0, 10),
  close: 100,
}));

test("uses benchmark dates across gaps and ignores future prices", () => {
  const prices = calendar
    .map(({ time }, i) => ({
      time,
      close: i === 0 ? 50 : i === 126 ? 200 : 100,
    }))
    .filter((_, i) => i !== 189);
  prices.push({ time: "2026-01-01", close: 500 });
  const ranks = relativeStrengthRatings(
    new Map([
      ["A", prices],
      ["B", calendar],
      ["C", calendar.slice(0, -1)],
    ]),
    calendar,
  );
  assert.deepEqual(ranks.get("A"), { months3: null, months6: 1, months12: 99 });
  assert.deepEqual(ranks.get("C"), { months3: null, months6: null, months12: null });
});

test("requires enough benchmark history for each horizon", () => {
  const histories = new Map([
    ["A", calendar],
    ["B", calendar],
  ]);
  assert.deepEqual(relativeStrengthRatings(histories, calendar.slice(-64)).get("A"), {
    months3: 50,
    months6: null,
    months12: null,
  });
  assert.deepEqual(relativeStrengthRatings(histories, []).get("A"), {
    months3: null,
    months6: null,
    months12: null,
  });
});

test("report streams histories and counts rated peers by horizon", () => {
  function* cache(): Generator<[string, typeof calendar]> {
    yield ["A", calendar];
    yield ["B", calendar];
    yield ["C", calendar.slice(-64)];
  }
  const report = ratingReport(cache(), calendar)!;
  assert.equal(report.date, calendar.at(-1)?.time);
  assert.deepEqual(report.counts, { months3: 3, months6: 2, months12: 2 });
  assert.equal(ratingReport(cache(), []), null);
});
