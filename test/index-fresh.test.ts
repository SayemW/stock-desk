// An index in the first hour after the bell: Yahoo has only a part of its volume then, and heavy selling is told by that.
import assert from "node:assert/strict";
import { afterEach, mock, test } from "node:test";
import { sessionBefore } from "../src/shared/calendar.ts";
import { sellingDays } from "../src/shared/market.ts";
import { unknownDays } from "../src/shared/unknown-days.ts";

const { db } = await import("../src/server/db.ts");
const { history } = await import("../src/server/yahoo.ts");

afterEach(() => {
  mock.timers.reset();
  mock.restoreAll();
  db.exec("DELETE FROM cache");
});

/** The index at `now`: even days of a volume of 100, and then `day` with a fall of 1% on a volume of 110, of which Yahoo has `part`. */
async function at(now: string, day: string, part: number) {
  mock.timers.enable({ apis: ["Date"], now: Date.parse(now) });
  const days = [day];
  while (days.length < 60) days.unshift(sessionBefore(days[0]!));
  const close = days.map((d) => (d === day ? 99 : 100)), volume = days.map((d) => (d === day ? 110 * part : 100));
  mock.method(globalThis, "fetch", async () => Response.json({ chart: { result: [{
    meta: { exchangeTimezoneName: "America/New_York" }, timestamp: days.map((d) => Date.parse(`${d}T15:00:00Z`) / 1000),
    indicators: { quote: [{ open: close, high: close.map((c) => c + 1), low: close.map((c) => c - 1), close, volume }] },
  }] } }));
  const { bars } = await history("^GSPC");
  return { volume: bars.at(-1)!.volume, before: bars.at(-2)!.volume, heavy: sellingDays(bars), unknown: unknownDays(bars) };
}

for (const [kind, day, soon, later] of [
  ["an ordinary day", "2026-12-23", "2026-12-23T21:08:00Z", "2026-12-23T22:20:00Z"],
  ["a short day", "2026-12-24", "2026-12-24T18:08:00Z", "2026-12-24T19:20:00Z"],
] as const) {
  test(`${kind}: an index's volume isn't known in the first hour after the bell, and a fall says so`, async () => {
    for (const part of [0.5, 0.65, 0.8, 1]) {
      assert.deepEqual(await at(soon, day, part), { volume: 0, before: 100, heavy: [], unknown: [day] }, String(part));
      mock.timers.reset();
      mock.restoreAll();
      db.exec("DELETE FROM cache");
    }
    assert.deepEqual(await at(later, day, 1), { volume: 110, before: 100, heavy: [day], unknown: [] });
  });
}
