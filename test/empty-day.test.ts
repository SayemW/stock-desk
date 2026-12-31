// The latest day, where Yahoo leaves it empty in the long answers and has it in the one for a single day.
import assert from "node:assert/strict";
import { test } from "node:test";
import { closedAt } from "../src/shared/calendar.ts";
import { emptyDay, parseChart, withDay, type ChartAnswer } from "../src/shared/yahoo-chart.ts";

const { foundSplits, isLarge } = await import("../src/server/found-splits.ts");
const { recentHistory } = await import("../src/server/yahoo.ts");
const DAYS = ["2026-12-17", "2026-12-18", "2026-12-21", "2026-12-22"];
const answer = (days: string[], closes: (number | null)[], previous?: number): ChartAnswer => ({ chart: { result: [{
  meta: { exchangeTimezoneName: "America/New_York", chartPreviousClose: previous },
  timestamp: days.map((d) => Date.parse(`${d}T14:30:00Z`) / 1000),
  indicators: { quote: [{ open: closes, high: closes, low: closes, close: closes, volume: closes.map((c) => c && 1000) }] },
}] } });
const long = answer(DAYS, [9, 10, 11, null]), closes = (all: { bars: { time: string; close: number }[] }) => all.bars.map((b) => `${b.time.slice(8)} ${b.close}`);

test("only a latest day without a price is missing", () => {
  assert.equal(emptyDay(long), "2026-12-22");
  assert.equal(emptyDay(answer(DAYS, [9, null, 11, 12])), null);
  assert.equal(emptyDay({ chart: { result: [] } }), null);
});

test("the day is put on where the close before it is the same, and else left out", () => {
  const all = parseChart("AAA", long), last = DAYS.slice(-1), put = (one: ChartAnswer) => closes(withDay(all, "2026-12-22", one, isLarge)).at(-1);
  assert.equal(put(answer(last, [12], 11.004)), "22 12", "rounded another way");
  assert.equal(put(answer(last, [12], 110)), "21 11", "another close, and not far from it");
  assert.equal(put(answer(last, [220], 200)), "22 220", "far, right after the last one: a split perhaps");
  assert.equal(closes(withDay(parseChart("AAA", answer(["2026-12-17", "2026-12-18", "2026-12-22"], [9, 10, null])), "2026-12-22", answer(last, [220], 200), isLarge)).at(-1), "18 10", "a day is missing between");
  assert.equal(put(answer(last, [12])), "21 11", "nothing to go by");
  assert.equal(put(answer(["2026-12-21"], [11], 10)), "21 11", "it has the day before only");
  assert.equal(put(answer(last, [null], 11)), "21 11");
  assert.equal(put({ chart: { result: [] } }), "21 11");
});

test("a missing day in between is noticed though the price hardly moved", () => {
  const gap = parseChart("AAA", answer(["2026-12-17", "2026-12-18", "2026-12-22"], [99, 100, null]));
  assert.equal(closes(withDay(gap, "2026-12-22", answer(DAYS.slice(-1), [101], 100.3), isLarge)).at(-1), "18 100");
});

test("an index gets its day after the session before, whatever Yahoo gives as the close before", () => {
  const one = answer(DAYS.slice(-1), [7360], 7301), index = (days: string[]) => parseChart("^GSPC", answer([...days, "2026-12-22"], [...days.map(() => 7349), null]));
  assert.equal(closes(withDay(index(DAYS.slice(0, 3)), "2026-12-22", one, isLarge)).at(-1), "22 7360");
  assert.equal(closes(withDay(index(DAYS.slice(0, 2)), "2026-12-22", one, isLarge)).at(-1), "18 7349");
});

test("the one day is asked for only when it's missing and its session is over", async (t) => {
  const asked: string[] = [], after = closedAt("2026-12-22") + 3_600_000;
  let now = after, whole = false, refuses = false;
  t.mock.method(Date, "now", () => now);
  t.mock.method(globalThis, "fetch", async (url: string | URL) => {
    const range = new URL(String(url)).searchParams.get("range")!;
    asked.push(range);
    if (range === "1d" && refuses) return new Response("no", { status: 404 });
    return Response.json(range === "1d" ? answer(DAYS.slice(-1), [12], 11) : whole ? answer(DAYS, [9, 10, 11, 12]) : long);
  });
  const look = async () => [closes(await recentHistory("AAA")).at(-1), asked.splice(0)];
  now = closedAt("2026-12-22") - 3_600_000;
  assert.deepEqual(await look(), ["21 11", ["5y"]], "it isn't over");
  now = after;
  assert.deepEqual(await look(), ["22 12", ["5y", "1d"]]);
  refuses = true;
  assert.deepEqual(await look(), ["21 11", ["5y", "1d"]]);
  whole = true;
  assert.deepEqual(await look(), ["22 12", ["5y"]]);
});

test("a reverse split on the empty day is found all the same", async (t) => {
  t.mock.timers.enable({ apis: ["Date"], now: closedAt("2026-12-22") + 7_200_000 });
  t.mock.method(globalThis, "fetch", async (url: string | URL) =>
    Response.json(String(url).includes("range=1d") ? answer(DAYS.slice(-1), [20.4], 20) : answer(DAYS, [1, 1, 1, null])));
  const all = await recentHistory("SPLIT");
  assert.deepEqual(foundSplits("SPLIT").map((s) => [s.date, s.ratio]), [["2026-12-22", 0.05]]);
  assert.deepEqual(closes(all), ["17 20", "18 20", "21 20", "22 20.4"]);
});
