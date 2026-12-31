// The app at home stopped at midday while it caught up: a price from then mustn't stand as the day's close after the bell.
import assert from "node:assert/strict";
import { beforeEach, test, type TestContext } from "node:test";
import { catchUp, takeMissing } from "../src/server/catch-up.ts";
import { barsOf } from "../src/server/bulk.ts";
import { downloadCloses, knownCloses } from "../src/server/closes.ts";
import { db } from "../src/server/db.ts";
import { HttpError } from "../src/server/fetch.ts";
import { PRICE_READING } from "../src/server/yahoo.ts";
import type { Bar } from "../src/shared/types.ts";
import { anew, client, count, DAYS, DUE, past, seen, steps, yahoo } from "./made-up-home.ts";

/** So many days behind that their closes come first. */
const MANY = Array.from({ length: 220 }, (_, i) => `M${i}`), MIDDAY = 40, CLOSE = 60, NOON = -180;
const daysTo = (last: number): Bar[] => DAYS.map((time) => ({ time, open: 50, high: 70, low: 30, close: time === DUE ? last : 50, volume: 1000 }));
const trade = (last: number) => { for (const symbol of MANY) yahoo.set(symbol, daysTo(last)); };
const save = db.prepare("INSERT OR REPLACE INTO prices (symbol, outcome, bars, fetched_at, splits, dividends, reading) VALUES (?, 'ok', ?, ?, '[]', '[]', ?)");
const refuse = async (): Promise<never> => { throw new HttpError(429, "refused"); };
const closes = () => [...new Set(MANY.map((symbol) => knownCloses(symbol).get(DUE)))];
const at = (t: TestContext, minutes: number) => { t.mock.method(Date, "now", () => past(minutes)); seen.asked = []; return past(minutes); };

/** All closes come, and then it's stopped before the first whole day. */
async function stoppedAt(t: TestContext, minutes: number, price: number) {
  trade(price);
  const now = at(t, minutes), stop = async () => { throw new Error("stopped"); };
  await assert.rejects(catchUp(MANY, { ...steps, now, whole: stop, month: stop }), /stopped/);
  assert.deepEqual(closes(), [price]);
}

beforeEach(() => {
  anew();
  for (const symbol of MANY) save.run(symbol, JSON.stringify(daysTo(0).filter((b) => b.time <= "2026-12-15")), past(-8 * 24 * 60), PRICE_READING);
});

for (const [when, minutes] of [["at midday", NOON], ["between the bell and the closing auction", 5]] as const) {
  test(`stopped ${when}, all closes are asked for again in the first round, and in the second`, async (t) => {
    await stoppedAt(t, minutes, MIDDAY);
    trade(CLOSE);
    for (const [round, asked] of [[21, 11], [40, 0], [76, 11]] as const) {
      at(t, round);
      assert.equal(await downloadCloses(MANY, { client }), "all");
      assert.deepEqual([count("closes"), closes()], [asked, [CLOSE]], `${round} minutes after the bell`);
    }
  });
}

test("where they can't be had in the first round, none from midday is left to stand as the close", async (t) => {
  await stoppedAt(t, NOON, MIDDAY);
  at(t, 21);
  assert.equal(await downloadCloses(MANY, { client: refuse }), "stopped");
  assert.deepEqual(closes(), [undefined]);
});

test("nor on a later day, where the app was closed in between", async (t) => {
  await stoppedAt(t, 5, MIDDAY);
  // In the first round of the next evening: the 24th closes at 1 PM.
  at(t, 21.5 * 60);
  assert.equal(await downloadCloses(MANY, { client: refuse }), "stopped");
  assert.deepEqual(closes(), [undefined]);
});

test("while the day trades, and with closes from the first round before the second, what is there stays", async (t) => {
  await stoppedAt(t, NOON, MIDDAY);
  at(t, NOON + 30);
  await downloadCloses(MANY, { client: refuse });
  assert.deepEqual(closes(), [MIDDAY]);
  trade(CLOSE);
  at(t, 21);
  await downloadCloses(MANY, { client });
  at(t, 76);
  assert.equal(await downloadCloses(MANY, { client: refuse }), "stopped");
  assert.deepEqual(closes(), [CLOSE]);
});

test("a stock that came whole at midday gets the day's close in the short form", async (t) => {
  for (const symbol of MANY) save.run(symbol, JSON.stringify(daysTo(MIDDAY).with(-1, { ...daysTo(MIDDAY).at(-1)!, partial: true })), past(NOON), PRICE_READING);
  trade(CLOSE);
  assert.equal(await takeMissing(MANY, { now: at(t, 21), client }), MANY.length);
  assert.deepEqual([count("latest"), seen.asked.length], [11, 11]);
  for (const symbol of MANY) assert.deepEqual([barsOf(symbol).length, barsOf(symbol).at(-1)!.close, barsOf(symbol).at(-1)!.partial], [60, CLOSE, undefined]);
});
