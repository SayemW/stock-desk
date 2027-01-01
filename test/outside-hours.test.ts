import assert from "node:assert/strict";
import { test } from "node:test";
import { makeLive } from "../src/server/live.ts";
import { patient } from "../src/server/patient.ts";
import { isLater, isSplitApart, outsideStale, readOutside, sideOf, stillOutside } from "../src/shared/outside-hours.ts";
import { closeText, outsideText } from "../src/web/header.ts";

const at = (text: string) => Date.parse(text);
/** What Yahoo says: the last close, when that was, and the last trade of all. */
const says = (close: number, closed: string, price: number | null, traded: string) => ({ chart: { result: [{
  meta: { regularMarketPrice: close, regularMarketTime: at(closed) / 1000 },
  timestamp: [at(closed) / 1000, at(traded) / 1000, at(traded) / 1000 + 60],
  indicators: { quote: [{ close: [close, price, null] }] },
}] } });
const CLOSE = "2026-12-22T21:00:00Z"; // Tuesday, 16:00 in New York

test("the hours before the open and after the close, also on a half day", () => {
  const sides = (...times: string[]) => times.map((time) => sideOf(at(time)));
  assert.deepEqual(sides("2026-12-22T08:59:00Z", "2026-12-22T09:00:00Z", "2026-12-22T14:29:00Z", "2026-12-22T14:30:00Z"), ["night", "before", "before", null]);
  assert.deepEqual(sides("2026-12-22T20:59:00Z", CLOSE, "2026-12-23T00:59:00Z", "2026-12-23T01:00:00Z"), [null, "after", "after", "night"]);
  assert.deepEqual(sides("2026-12-24T18:00:00Z", "2026-12-24T22:00:00Z", "2026-12-25T15:00:00Z"), ["after", null, null]);
});

test("the night belongs to the day it leads into: from Sunday to Thursday, and none before a holiday", () => {
  const night = (time: string) => sideOf(at(time)) === "night";
  assert.ok(night("2026-12-21T01:00:00Z"), "Sunday, 20:00");
  assert.ok(!night("2026-12-21T00:59:00Z"), "Sunday, 19:59");
  assert.ok(night("2026-12-24T08:59:00Z"), "into Christmas Eve");
  assert.ok(!night("2026-12-25T02:00:00Z"), "into Christmas");
  assert.ok(!night("2026-12-19T03:00:00Z"), "Friday evening");
  const trade = { when: "night" as const, at: at("2026-12-23T04:27:00Z") };
  assert.ok(stillOutside(trade, at("2026-12-23T04:30:00Z")));
  assert.ok(stillOutside(trade, at("2026-12-23T14:29:00Z")));
  assert.ok(!stillOutside(trade, at("2026-12-23T14:30:00Z")));
  assert.ok(!stillOutside(trade, at("2026-12-23T21:30:00Z")));
  assert.ok(!stillOutside(trade, at("2026-12-24T03:00:00Z")), "another night");
});

test("in the night the ordinary answer has the latest price without its time, if there is one", () => {
  const now = at("2026-12-23T04:30:00Z"), answer = says(134.93, CLOSE, 136.1, "2026-12-23T00:59:00Z");
  const withDay = (fulldayPrice: number) => ({ chart: { result: [{ ...answer.chart.result[0]!, meta: { ...answer.chart.result[0]!.meta, fulldayPrice } }] } });
  assert.deepEqual(readOutside("NVDA", withDay(133.5), now), { symbol: "NVDA", when: "night", price: 133.5, close: 134.93, at: now, untimed: true });
  assert.equal(readOutside("NVDA", withDay(134.93), now)?.when, "after", "nothing traded in the night");
  assert.equal(readOutside("NVDA", withDay(136.1), now)?.when, "after");
  assert.equal(readOutside("NVDA", withDay(133.5), at("2026-12-23T09:30:00Z"))?.when, "after", "after 4:00 nobody knows whether it's still from the night");
});

test("the later trade counts, and one with its time before one without", () => {
  const trade = (time: string, price: number, more = {}) => ({ symbol: "A", when: "night" as const, price, close: 10, at: at(time), ...more }), asked = { untimed: true as const };
  assert.ok(isLater(trade("2026-12-23T04:01:00Z", 11), trade("2026-12-23T04:00:00Z", 12)));
  assert.ok(!isLater(trade("2026-12-23T03:59:00Z", 11), trade("2026-12-23T04:00:00Z", 12)));
  assert.ok(isLater(trade("2026-12-23T03:59:30Z", 11), trade("2026-12-23T04:00:00Z", 11, asked)));
  assert.ok(!isLater(trade("2026-12-23T04:01:00Z", 11, asked), trade("2026-12-23T04:00:00Z", 12)), "an answer may be a minute old");
  assert.ok(isLater(trade("2026-12-23T04:05:00Z", 11, asked), trade("2026-12-23T04:00:00Z", 12)));
  assert.ok(!isLater(trade("2026-12-23T04:05:00Z", 12, asked), trade("2026-12-23T04:00:00Z", 12)), "the same price keeps its time");
});

test("the last trade and its time, against the close", () => {
  const now = at("2026-12-22T22:58:00Z");
  assert.deepEqual(readOutside("NVDA", says(134.93, CLOSE, 136.10999, "2026-12-22T22:57:52Z"), now), { symbol: "NVDA", when: "after", price: 136.11, close: 134.93, at: at("2026-12-22T22:57:52Z") });
  assert.equal(readOutside("UG", says(9.06, CLOSE, 9.06, CLOSE), now), null, "nothing traded since the close");
  assert.equal(readOutside("BRK.B", says(584.17, "2026-12-22T21:02:34Z", 584.17, "2026-12-22T21:02:34Z"), now), null, "the closing price, dated late");
  assert.equal(readOutside("X", { chart: {} }, now), null);
});

test("it holds until regular trading is on again, over a night, a weekend and a holiday", () => {
  const tuesday = { when: "after" as const, at: at("2026-12-23T00:59:00Z") }, wednesday = { when: "before" as const, at: at("2026-12-23T13:00:00Z") };
  assert.ok(stillOutside(tuesday, at("2026-12-23T07:00:00Z")));
  assert.ok(stillOutside(tuesday, at("2026-12-23T14:29:00Z")));
  assert.ok(!stillOutside(tuesday, at("2026-12-23T14:30:00Z")));
  assert.ok(!stillOutside(tuesday, at("2026-12-23T21:30:00Z")), "another day has traded since");
  assert.ok(stillOutside(wednesday, at("2026-12-23T14:29:00Z")));
  assert.ok(!stillOutside(wednesday, at("2026-12-23T21:30:00Z")));
  assert.ok(stillOutside({ when: "after", at: at("2026-12-24T19:00:00Z") }, at("2026-12-27T15:00:00Z")), "from Christmas Eve to the Sunday");
});

test("on the morning of a split its close can be on the old shares still, which a few cents apart isn't", () => {
  const apart = (theirs: number, ours: number) => isSplitApart({ close: theirs }, ours);
  // Yahoo's of 29 December 2026 at 14:11 UTC, with the page's own: AIDX, BOXL, DUO, FFAI, and SMX the day after its split of odd shares.
  for (const [theirs, ours] of [[0.1107, 2.214], [0.1552, 1.8624], [0.4382, 4.382], [0.048, 3.872], [2.0616, 7.705]] as const) assert.ok(apart(theirs, ours), `${theirs} and ${ours}`);
  assert.ok(apart(200, 50) && apart(50, 200) && apart(30, 20), "4:1 either way round, and 3:2");
  for (const [theirs, ours] of [[7.705, 7.705], [343.76, 343.9], [0.86, 0.855], [10, 10.6]] as const) assert.ok(!apart(theirs, ours), `${theirs} and ${ours}`);
});

test("before the bell of a split that nobody lists yet, the close is the one that Yahoo's own change is from", () => {
  const now = at("2026-12-31T13:39:00Z");
  const read = (close: number, price: number, fulldayChange?: number, chartPreviousClose?: number) => {
    const day = says(close, "2026-12-30T21:00:00Z", price, "2026-12-31T13:38:43Z").chart.result[0]!;
    return readOutside("A", { chart: { result: [{ ...day, meta: { ...day.meta, fulldayPrice: price, chartPreviousClose, ...(fulldayChange !== undefined && { fulldayChange }) } }] } }, now)?.close;
  };
  // Yahoo's of 31 December 2026: WHLR on the morning of its 1:5, OMSW of its 1:40, and RWT and JPM, whose close it has twice, some cents apart.
  assert.equal(read(0.2723, 1.2316, -0.1299, 0.2552), 1.3615);
  assert.equal(read(0.0389, 1.878, 0.322, 0.0331), 1.556);
  assert.equal(read(2.31, 2.3, -0.025), 2.31);
  assert.equal(read(308.22, 307.15, -1.11), 308.22);
  assert.equal(read(400, 101, 1), 100, "four new shares for one");
  assert.equal(read(0.2723, 1.2316, 0.9593), 0.2723, "one that really is at 4.5 times its close");
  assert.equal(read(40, 10, -30), 40, "and one that lost three quarters");
  assert.equal(read(20, 20.4, 10.4, 10), 20, "one that doubled the day before, with the change since then");
  assert.equal(read(0.2723, 1.2316), 0.2723, "where Yahoo names no change");
  // In the evening the change can still be from the day before's close: here of one that rose by 150%.
  const evening = says(10, CLOSE, 10.4, "2026-12-22T22:57:52Z").chart.result[0]!;
  assert.equal(readOutside("A", { chart: { result: [{ ...evening, meta: { ...evening.meta, fulldayPrice: 10.4, fulldayChange: 6.4 } }] } }, at("2026-12-22T22:58:00Z"))?.close, 10);
});

test("asked for each minute in these hours, and once an hour when nothing trades", () => {
  const evening = at("2026-12-22T23:00:00Z"), night = at("2026-12-25T01:00:30Z");
  assert.ok(!outsideStale(evening, evening + 50_000));
  assert.ok(outsideStale(evening, evening + 60_000));
  assert.ok(outsideStale(at("2026-12-23T05:00:00Z"), at("2026-12-23T05:01:00Z")), "in the night, too");
  assert.ok(!outsideStale(night, night + 50 * 60_000));
});

test("the live answer has it only outside regular trading, and one that can't be renewed goes with the open", async (t) => {
  t.mock.method(console, "error", () => {});
  const state = { now: at("2026-12-23T13:00:20Z"), fail: false, urls: [] as string[] };
  const client = patient(async (url) => {
    state.urls.push(url);
    if (state.fail) throw new Error("refused");
    if (url.includes("/spark?")) return Response.json({ spark: { result: [] } });
    return Response.json(says(100, CLOSE, 103, "2026-12-23T13:00:00Z"));
  }, () => state.now);
  const live = makeLive(client, () => state.now), wanted = { symbols: ["AAPL", "NVDA"], open: "AAPL" };
  assert.deepEqual(await live(wanted), { phase: "closed", quotes: {}, today: null, outside: { symbol: "AAPL", when: "before", price: 103, close: 100, at: at("2026-12-23T13:00:00Z") } });
  assert.equal(state.urls.length, 2, "the stock on the chart, and the others in one");
  await live({ symbols: ["^IXIC"], open: "^GSPC" });
  assert.equal(state.urls.length, 2, "an index has none");
  state.fail = true;
  state.now = at("2026-12-23T14:29:59Z");
  assert.equal((await live(wanted)).outside?.price, 103);
  state.now = at("2026-12-23T14:30:00Z");
  assert.equal((await live(wanted)).outside, undefined);
});

/** Two rows with a price before the open, one without, and one that Yahoo doesn't know. */
function rowsAt(start: string) {
  const state = { now: at(start), urls: [] as string[] };
  const day = (price: number | null) => [says(100, CLOSE, price, start).chart.result[0]!];
  const known: Record<string, unknown> = { NVDA: day(103), "BRK-B": day(98), EEFT: [{ meta: { regularMarketPrice: 70 }, indicators: { quote: [{}] } }] };
  const client = patient(async (url) => {
    state.urls.push(url);
    const { searchParams, pathname } = new URL(url), names = searchParams.get("symbols")?.split(",");
    // By the minute, the open stock's too: an hour's bar has the time of its start.
    if (searchParams.has("includePrePost")) assert.equal(searchParams.get("interval"), "1m");
    if (!names) return Response.json({ chart: { result: known[pathname.split("/").at(-1)!] } });
    return Response.json({ spark: { result: names.flatMap((symbol) => (known[symbol] && searchParams.has("includePrePost") ? [{ symbol, response: known[symbol] }] : [])) } });
  }, () => state.now);
  return { state, live: makeLive(client, () => state.now), beyond: () => state.urls.filter((url) => url.includes("/spark?") && url.includes("includePrePost=true")).length };
}

test("the rows have theirs too, twenty in a request and once a minute at most", async () => {
  const { state, live, beyond } = rowsAt("2026-12-23T13:00:20Z"), rows = { symbols: ["^GSPC", "NVDA", "BRK.B", "EEFT", "GONE"], open: null };
  const before = (symbol: string, price: number) => ({ symbol, when: "before", price, close: 100, at: at("2026-12-23T13:00:20Z") });
  assert.deepEqual(await live(rows), { phase: "closed", quotes: {}, today: null, outsides: [before("NVDA", 103), before("BRK.B", 98)] });
  assert.deepEqual(new URL(state.urls[0]!).searchParams.get("symbols"), "NVDA,BRK-B,EEFT,GONE");
  state.now += 50_000;
  await live(rows);
  assert.equal(state.urls.length, 1, "also not for those without one");
  assert.equal((await live({ symbols: ["NVDA"], open: "NVDA" })).outside?.price, 103);
  assert.equal(state.urls.length, 1, "opened from the list, it is there already");
  state.now += 10_000;
  await live({ symbols: [...rows.symbols, ...Array.from({ length: 41 }, (_, i) => `S${i}`)], open: null });
  assert.equal(beyond(), 4);
});

test("the rows' prices come beside those of the day in the evening, and not while the market trades", async () => {
  const { state, live, beyond } = rowsAt("2026-12-22T22:30:00Z");
  assert.deepEqual((await live({ symbols: ["NVDA"], open: null })).outsides?.map((o) => o.when), ["after"]);
  state.now = at("2026-12-23T14:30:00Z");
  assert.ok(!("outsides" in await live({ symbols: ["NVDA"], open: null })));
  assert.equal(beyond(), 1);
});

test("two lists asked for at once have a stock they share in one request", async () => {
  const { state, live } = rowsAt("2026-12-23T13:00:20Z");
  const both = await Promise.all([live({ symbols: ["NVDA", "EEFT"], open: null }), live({ symbols: ["NVDA", "BRK.B"], open: null })]);
  assert.deepEqual(both.map(({ outsides }) => outsides?.map((o) => o.symbol)), [["NVDA"], ["NVDA", "BRK.B"]]);
  assert.deepEqual(state.urls.map((url) => new URL(url).searchParams.get("symbols")), ["NVDA,EEFT", "BRK-B"]);
});

test("what the band says of when a price is from", () => {
  const evening = { symbol: "A", when: "after", price: 136.11, close: 134.93, at: at("2026-12-22T22:57:52Z") } as const;
  assert.equal(outsideText(evening, at("2026-12-22T23:00:00Z")), "After hours, 5:57 PM ET");
  assert.equal(outsideText(evening, at("2026-12-23T12:00:00Z")), "After hours, 22 Dec, 5:57 PM ET");
  assert.equal(outsideText({ ...evening, when: "before", at: at("2026-12-23T13:05:00Z") }, at("2026-12-23T13:06:00Z")), "Pre-market, 8:05 AM ET");
  assert.equal(outsideText({ ...evening, when: "night", at: at("2026-12-23T04:27:00Z") }, at("2026-12-23T04:27:10Z")), "Overnight, 11:27 PM ET");
  assert.equal(outsideText({ ...evening, when: "night", untimed: true }, at("2026-12-23T04:27:10Z")), "Overnight");
  const said = (time: string, now: string, partial?: true) => closeText({ time, partial }, at(now));
  assert.equal(said("2026-12-22", "2026-12-22T18:00:00Z", true), "Today so far");
  assert.equal(said("2026-12-22", "2026-12-22T23:00:00Z"), "At the close, 4:00 PM ET");
  assert.equal(said("2026-12-22", "2026-12-23T12:00:00Z"), "At the close, 22 Dec, 4:00 PM ET");
  assert.equal(said("2026-12-24", "2026-12-24T19:00:00Z"), "At the close, 1:00 PM ET", "a half day");
  assert.equal(said("2025-12-22", "2026-12-22T23:00:00Z"), "At the close, 22 Dec 2025, 4:00 PM ET");
});
