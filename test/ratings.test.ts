import { ratingReport } from "../src/shared/ratings.ts";
import { test } from "node:test";
import assert from "node:assert/strict";
import { rankSnapshots, relativeStrengthRatings, strengthScores } from "../src/shared/ratings.ts";

const a = { symbol: "A", months3: 2, months6: 0.5, months12: 0 };
const b = { symbol: "B", months3: 1, months6: 2, months12: 0 };
const c = { symbol: "C", months3: 0.5, months6: 1, months12: null };

test("orders by returns independently, including losses and ties", () => {
  const ranks = rankSnapshots([b, c, a]);
  assert.deepEqual(ranks.get("A"), { months3: 99, months6: 1, months12: 50 });
  assert.deepEqual(ranks.get("B"), { months3: 50, months6: 99, months12: 50 });
  assert.deepEqual(ranks.get("C"), { months3: 1, months6: 50, months12: null });
});

test("invalid observations and singletons stay unrated", () => {
  const ranks = rankSnapshots([
    a,
    { ...b, months3: NaN, months6: null, months12: NaN },
    { ...c, months3: null, months6: Infinity, months12: -Infinity },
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
  assert.deepEqual(ranks.get("A"), { months3: 50, months6: null, months12: null });
  assert.deepEqual(ranks.get("C"), { months3: null, months6: null, months12: null });
});

test("requires enough benchmark history for each horizon", () => {
  const histories = new Map([
    ["A", calendar],
    ["B", calendar],
  ]);
  assert.deepEqual(relativeStrengthRatings(histories, calendar.slice(-63)).get("A"), {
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
    yield ["C", calendar.slice(-63)];
  }
  const report = ratingReport(cache(), calendar)!;
  assert.equal(report.date, calendar.at(-1)?.time);
  assert.deepEqual(report.counts, { months3: 3, months6: 2, months12: 2 });
  assert.equal(ratingReport(cache(), []), null);
});

test("short windows include the latest close and use every session in each average", () => {
  const prices = calendar.map((bar, i) => ({ ...bar, close: i === 252 ? 163 : i === 189 ? 289 : 100 }));
  const scores = strengthScores(prices, calendar);
  assert.equal(scores.months3, 163 / 101);
  assert.equal(scores.months6, 163 / 102);
});

test("12M weights cumulative returns 40/20/20/20 before ranking", () => {
  const prices = calendar.map((bar, i) => ({ ...bar, close: i === 189 ? 50 : i === 126 ? 200 : i === 63 ? 25 : i === 0 ? 400 : 100 }));
  // 40% of +100%, then 20% each of -50%, +300%, -75%.
  assert.equal(strengthScores(prices, calendar).months12, 0.75);
  const ranks = relativeStrengthRatings([["A", prices], ["B", calendar]], calendar);
  assert.equal(ranks.get("A")?.months12, 99);
});

test("invalid interior close blocks averages but leaves valid return endpoints usable", () => {
  for (const close of [0, -1, NaN, Infinity]) {
    const prices = calendar.with(-2, { ...calendar.at(-2)!, close });
    assert.deepEqual(strengthScores(prices, calendar), { months3: null, months6: null, months12: 0 });
  }
});

test("historical ranks match separate as-of runs and never fill missing endpoints", () => {
  const days = Array.from({ length: 505 }, (_, i) => ({
    time: new Date(Date.UTC(2024, 0, i + 1)).toISOString().slice(0, 10), close: 100,
  }));
  const histories: [string, typeof days][] = [
    ["A", days.map((d, i) => ({ ...d, close: i < 253 ? 100 + i : 600 - i }))],
    ["B", days],
    ["C", days.slice(1)],
  ];
  const report = ratingReport(histories, days)!;
  assert.equal(report.ratings.A.months12, 1);
  for (const [i, back] of [5, 21, 126, 252].entries()) {
    const snapshot = report.prior[i];
    const reference = relativeStrengthRatings(histories.map(([s, bars]) => [s, bars.slice(0, -back)]), days.slice(0, -back));
    assert.equal(snapshot.date, days.at(-1 - back)!.time);
    for (const [s, rank] of reference) assert.equal(snapshot.ranks[s], rank.months12);
  }
  assert.deepEqual(report.prior[3].ranks, { A: 99, B: 1, C: null });
});
