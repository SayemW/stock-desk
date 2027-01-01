// Yahoo's answer about the day of a split can have the price on the new shares and the range still on the old ones.
import assert from "node:assert/strict";
import { test } from "node:test";
import { makeLive } from "../src/server/live.ts";
import { patient } from "../src/server/patient.ts";
import { getHistory } from "../src/web/kept.ts";

const at = (text: string) => Date.parse(text);
const NOW = at("2026-12-31T16:43:00Z"), TRADED = at("2026-12-31T14:46:06Z") / 1000;

/** LANV on 31 December 2026, the day of its 1:20, as the open stock and as another row. */
async function look(close: number) {
  const meta = {
    exchangeTimezoneName: "America/New_York", chartPreviousClose: 21, regularMarketVolume: 229, regularMarketDayHigh: 1.2, regularMarketDayLow: 1.04, regularMarketTime: TRADED,
    currentTradingPeriod: { regular: { end: at("2026-12-31T21:00:00Z") / 1000 } },
  };
  const day = { meta, timestamp: [TRADED], indicators: { quote: [{ open: [1.09], high: [1.2], low: [1.04], close: [close], volume: [229] }] } };
  const client = patient((url) => Promise.resolve(Response.json(url.includes("/chart/") ? { chart: { result: [day] } } : { spark: { result: [{ symbol: "OTHER", response: [day] }] } })), () => NOW);
  const { quotes, today } = await makeLive(client, () => NOW)({ symbols: ["OTHER"], open: "LANV" }), { open, high, low } = today!.bar;
  return { bar: [open, high, low, today!.bar.close], row: [quotes.OTHER!.price, quotes.OTHER!.soFar?.low] };
}

test("nothing is shown above or below such a day's close, in the chart and in the row", async () => {
  assert.deepEqual(await look(21), { bar: [21, 21, 21, 21], row: [21, undefined] });
  assert.deepEqual(await look(1.25), { bar: [1.09, 1.2, 1.04, 1.25], row: [1.25, 1.04] }, "a close a little outside keeps the range");
});

test("nor where it comes with the days before, which stay as they are", async (t) => {
  const day = (time: string, open: number, high: number, low: number, close: number) => ({ time, open, high, low, close, volume: 9 });
  const bars = [day("2026-12-29", 20, 23, 19, 22), day("2026-12-30", 22, 22.5, 20.5, 20), day("2026-12-31", 1.09, 1.2, 1.04, 21)];
  Object.assign(globalThis, { localStorage: { getItem: () => null, setItem: () => {}, removeItem: () => {} } });
  t.mock.method(globalThis, "fetch", (url: string) => Promise.resolve(url === "/n/current" ? new Response("", { status: 404 }) : Response.json({ symbol: "D", bars, fetchedAt: "2026-12-31T22:00:00Z" })));
  assert.deepEqual((await getHistory("D")).bars, [bars[0], bars[1], day("2026-12-31", 21, 21, 21, 21)]);
});
