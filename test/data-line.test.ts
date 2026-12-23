import assert from "node:assert/strict";
import { test } from "node:test";
import { asOf, cardOf, lineOf, type State } from "../src/web/data-line.ts";

process.env.TZ = "America/Los_Angeles";
// Wednesday 23 December 2026; the 24th closes at 13:00 in New York, the 25th is a holiday.
const at = (time: string, day = "2026-12-23") => Date.parse(`${day}T${time}:00-05:00`);
const TUE = "2026-12-22", WED = "2026-12-23", times = { ratings: 86, figures: 93 };
const state = (more: Partial<State> = {}): State => ({ day: TUE, newest: 0, ...more });
const said = (now: number, more: Partial<State> = {}) => { const line = lineOf(state(more), now); return line && [line.what, line.text, line.short]; };

test("live only while prices do come in", () => {
  const now = at("11:00");
  assert.deepEqual(said(now, { newest: now - 60_000 }), ["live", "Live · ratings from Tue", "Live"]);
  assert.deepEqual(said(now, { newest: now - 10 * 60_000 }), ["ratings", "Ratings from Tue", "Ratings from Tue"]);
  assert.deepEqual(said(now), ["ratings", "Ratings from Tue", "Ratings from Tue"]);
  assert.equal(said(at("16:00"), { newest: at("16:00") - 1000 })![0], "waiting");
  assert.equal(said(at("13:01", "2026-12-24"), { day: WED, newest: at("13:00", "2026-12-24") })![0], "waiting", "a half day is over at one");
});

test("after the close the measured time, rounded up to ten minutes, then soon, then late", () => {
  assert.deepEqual(said(at("16:05"), { times }), ["waiting", "Today's ratings around 2:30 PM", "Ratings 2:30 PM"]);
  assert.equal(said(at("17:30"), { times })![1], "Today's ratings around 2:30 PM");
  assert.equal(said(at("17:31"), { times })![1], "Today's ratings soon");
  assert.deepEqual(said(at("18:31"), { times }), ["ratings", "Ratings from Tue, today's are late", "Ratings from Tue"]);
  assert.equal(said(at("18:31"), { times, busy: true })![1], "Today's ratings soon", "not late while it's being worked out");
});

test("with nothing measured no time is named", () => {
  for (const none of [undefined, { ratings: null, figures: null }]) assert.equal(said(at("16:05"), { times: none })![1], "Today's ratings later today");
  assert.equal(said(at("03:30", "2026-12-24"))![1], "Wed's ratings still to come");
  assert.equal(said(at("04:01", "2026-12-24"))![1], "Ratings from Tue, Wed's are late");
});

test("up to date from the ratings on until the next opening, holidays included", () => {
  for (const now of [at("17:30"), at("09:29", "2026-12-24")]) assert.deepEqual(said(now, { day: WED }), ["fresh", "Up to date", "Up to date"]);
  for (const day of ["2026-12-25", "2026-12-27"]) assert.equal(said(at("12:00", day), { day: "2026-12-24" })![0], "fresh");
});

test("a missing day is told as late, also while trading, and an older day by its date", () => {
  const now = at("11:00");
  assert.equal(said(now, { day: "2026-12-21", newest: now })![1], "Ratings from Mon, newer ones are late");
  assert.equal(said(now, { day: "2026-12-14" })![1], "Ratings from 14 Dec, newer ones are late");
  assert.equal(said(now, { companies: "2026-12-18", newest: now })![1], "Company figures from 18 Dec");
  assert.equal(said(now, { day: null }), null);
});

test("the card says of each what it is from, and when the next is there", () => {
  const card = (now: number, more: Partial<State> = {}) => cardOf(state(more), now).map(([, text]) => text);
  assert.deepEqual(card(at("11:00"), { times, newest: at("11:00") }), ["Live", "Tue, 22 Dec · next around 2:30 PM", "Tue, 22 Dec · next around 2:40 PM", "Thu, 24 Dec · closes early, 10:00 AM"]);
  assert.deepEqual(card(at("16:05"), { times, newest: at("15:59") }).slice(0, 2), ["Wed, 23 Dec, close", "Tue, 22 Dec · next around 2:30 PM"]);
  assert.deepEqual(card(at("18:00"), { day: WED, figuresDay: TUE }).slice(1, 3), ["Wed, 23 Dec · next after Thu's close", "Tue, 22 Dec · newer ones to come"]);
  assert.equal(card(at("11:00"), { newest: at("10:40") })[0], "Wed, 23 Dec, 7:40 AM", "a trade during the day isn't its close");
  assert.equal(card(at("08:00", "2026-12-25"), { day: "2026-12-24" })[3], "Mon, 28 Dec");
  assert.equal(card(at("08:00"))[3], "Wed, 23 Dec", "before the opening it's this day");
});

test("the printed page names both days", () => {
  assert.equal(asOf({ day: TUE, newest: at("11:00") }), "Prices 23 Dec 2026, 8:00 AM · ratings 22 Dec 2026");
  assert.equal(asOf({ day: TUE, newest: 0 }), "Ratings 22 Dec 2026");
});

test("beside an hour stands the day where the person is", () => {
  process.env.TZ = "Asia/Tokyo";
  try {
    const now = at("13:20"), [prices, ratings, , next] = cardOf(state({ times, newest: at("13:10") }), now).map(([, text]) => text);
    assert.equal(prices, "Thu, 24 Dec, 3:10 AM");
    assert.equal(ratings, "Tue, 22 Dec · next around 7:30 AM");
    assert.equal(next, "Thu, 24 Dec · closes early, Fri 3:00 AM");
    assert.match(cardOf(state({ day: WED, times }), at("09:00", "2026-12-24"))[1]![1], /next Fri around 4:30 AM$/);
    assert.equal(asOf({ day: TUE, newest: at("13:10") }), "Prices 24 Dec 2026, 3:10 AM · ratings 22 Dec 2026");
  } finally {
    process.env.TZ = "America/Los_Angeles";
  }
});
