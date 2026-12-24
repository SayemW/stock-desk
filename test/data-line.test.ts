import assert from "node:assert/strict";
import { test } from "node:test";
import { asOf, cardOf, isNear, lineOf, type State } from "../src/web/data-line.ts";
import { expectedOf, passed } from "../src/web/expected.ts";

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
  assert.equal(said(at("16:00"), { times, newest: at("16:00") - 1000 })![0], "waiting");
  assert.equal(said(at("13:01", "2026-12-24"), { times, day: WED, newest: at("13:00", "2026-12-24") })![0], "waiting", "a half day is over at one");
});

test("after the close about when, in the last hour in how many minutes, and then that it takes longer", () => {
  assert.deepEqual(said(at("16:05"), { times }), ["waiting", "New ratings around 5:30 PM ET", "Ratings 5:30 PM ET"]);
  assert.equal(said(at("16:05"), { times: { ratings: 118, figures: 200 } })![1], "New ratings around 6 PM ET", "a full hour without its zeros");
  assert.equal(said(at("16:29"), { times })![1], "New ratings around 5:30 PM ET");
  assert.deepEqual(said(at("16:30"), { times }), ["waiting", "New ratings in about 60 min", "Ratings in 60 min"]);
  assert.equal(said(at("17:19"), { times })![1], "New ratings in about 15 min");
  assert.deepEqual(said(at("17:20"), { times }), ["waiting", "New ratings in about 10 min", "Ratings in 10 min"]);
  assert.equal(said(at("17:29"), { times })![1], "New ratings in about 5 min");
  for (const now of [at("17:30"), at("17:39")]) assert.equal(said(now, { times })![1], "New ratings in about 5 min", "half of all evenings are a little later");
  for (const now of [at("17:40"), at("23:00"), at("03:59", "2026-12-24")]) assert.deepEqual(said(now, { times }), ["waiting", "Taking longer than usual", "Taking longer"]);
});

test("an evening that failed is late from twelve hours after the close on, but not while it's being worked out", () => {
  const morning = at("04:01", "2026-12-24");
  assert.deepEqual(said(morning, { times }), ["ratings", "Ratings from Tue, Wed's are late", "Ratings from Tue"]);
  assert.equal(said(morning, { times, busy: true })![1], "Taking longer than usual");
  assert.equal(cardOf(state({ times }), morning)[1]![1], "Tue, 22 Dec · the next is late");
});

test("a short day's come three hours earlier", () => {
  const thursday = (time: string) => said(at(time, "2026-12-24"), { day: WED, times })![1];
  assert.equal(thursday("13:05"), "New ratings around 2:30 PM ET");
  assert.equal(thursday("14:21"), "New ratings in about 10 min");
  assert.equal(thursday("14:40"), "Taking longer than usual");
});

test("where no time is known none is named", () => {
  for (const none of [undefined, { ratings: null, figures: null }]) {
    assert.equal(said(at("16:05"), { times: none })![1], "Ratings from Tue");
    assert.equal(cardOf(state({ times: none }), at("16:05"))[1]![1], "Tue, 22 Dec");
  }
});

test("up to date from the ratings on until the next opening, holidays included", () => {
  for (const now of [at("17:30"), at("09:29", "2026-12-24")]) assert.deepEqual(said(now, { day: WED }), ["fresh", "Up to date", "Up to date"]);
  for (const day of ["2026-12-25", "2026-12-27"]) assert.equal(said(at("12:00", day), { day: "2026-12-24" })![0], "fresh");
});

test("not up to date while some stocks' prices are still to come", () => {
  const now = at("17:30"), prices = (more: Partial<State>, when = now) => cardOf(state({ day: WED, ...more }), when)[0]![1];
  assert.deepEqual(said(now, { day: WED, lacking: 1 }), ["waiting", "Prices of 1 stock still to come", "1 stock to come"]);
  assert.deepEqual(said(now, { day: WED, lacking: 1204 }), ["waiting", "Prices of 1,204 stocks still to come", "1,204 stocks to come"]);
  assert.equal(prices({ lacking: 12 }), "Wed, 23 Dec, close · 12 stocks to come");
  for (const lacking of [0, undefined]) {
    assert.equal(said(now, { day: WED, lacking })![0], "fresh");
    assert.equal(prices({ lacking }), "Wed, 23 Dec, close");
  }
  assert.equal(said(now, { day: WED, lacking: 12, companies: TUE })![1], "Company figures from 22 Dec", "the older thing comes first");
  assert.equal(said(at("17:20"), { times, lacking: 12 })![1], "New ratings in about 10 min", "nor in the way of what the evening waits for");
  assert.equal(prices({ day: TUE, lacking: 12 }), "Tue, 22 Dec, close");
  assert.equal(said(at("11:00", "2026-12-24"), { day: WED, lacking: 12 })![1], "Ratings from Wed", "nor while there is trading");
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
  assert.deepEqual(card(at("11:00"), { times, newest: at("11:00") }), ["Live", "Tue, 22 Dec · next around 5:30 PM ET", "Tue, 22 Dec · next around 5:40 PM ET", "Thu, 24 Dec · closes early, 1:00 PM ET"]);
  assert.deepEqual(card(at("16:05"), { times, newest: at("15:59") }).slice(0, 2), ["Wed, 23 Dec, close", "Tue, 22 Dec · next around 5:30 PM ET"]);
  assert.deepEqual(card(at("18:00"), { times, day: WED, figuresDay: TUE }).slice(1, 3), ["Wed, 23 Dec · next Thu around 2:30 PM ET", "Tue, 22 Dec · taking longer than usual"]);
  assert.deepEqual(card(at("17:20"), { times }).slice(1, 3), ["Tue, 22 Dec · next in about 10 min", "Tue, 22 Dec · next in about 20 min"]);
  assert.equal(card(at("11:00"), { newest: at("10:40") })[0], "Wed, 23 Dec, 10:40 AM ET", "a trade during the day isn't its close");
  assert.equal(card(at("08:00", "2026-12-25"), { day: "2026-12-24" })[3], "Mon, 28 Dec");
  assert.equal(card(at("08:00"))[3], "Wed, 23 Dec", "before the opening it's this day");
});

test("the printed page names both days", () => {
  assert.equal(asOf({ day: TUE, newest: at("11:00") }), "Prices 23 Dec 2026, 11:00 AM ET · ratings 22 Dec 2026");
  assert.equal(asOf({ day: TUE, newest: 0 }), "Ratings 22 Dec 2026");
});

test("the words are the same wherever the reader is, and a day beside an hour is New York's", () => {
  const evening = { times: { ratings: 551, figures: 600 } }, now = at("16:30");
  const all = () => [said(now, evening), said(at("00:20", "2026-12-24"), evening), cardOf(state({ times, newest: at("13:10") }), at("13:20")), asOf({ day: TUE, newest: at("13:10") })];
  try {
    for (const zone of ["America/Los_Angeles", "Europe/Berlin", "Asia/Tokyo"]) {
      process.env.TZ = zone;
      const [first, second, card, printed] = all();
      assert.deepEqual(first!.slice(1), ["New ratings Thu around 1:20 AM ET", "Ratings Thu 1:20 AM ET"], zone);
      assert.deepEqual(second!.slice(1), ["New ratings in about 60 min", "Ratings in 60 min"], zone);
      assert.deepEqual((card as [string, string][]).map(([, text]) => text), ["Wed, 23 Dec, 1:10 PM ET", "Tue, 22 Dec · next around 5:30 PM ET", "Tue, 22 Dec · next around 5:40 PM ET", "Thu, 24 Dec · closes early, 1:00 PM ET"], zone);
      assert.equal(printed, "Prices 23 Dec 2026, 1:10 PM ET · ratings 22 Dec 2026", zone);
    }
  } finally {
    process.env.TZ = "America/Los_Angeles";
  }
});

test("what the host knows of the evening goes before the usual time, and gives the new one when it slips", () => {
  const expected = (ratings: number | null, session = WED) => ({ times, expected: { session, ratings, figures: at("19:15") } });
  assert.deepEqual(said(at("16:05"), expected(at("17:52"))), ["waiting", "New ratings around 6 PM ET", "Ratings 6 PM ET"], "known before it slips");
  assert.deepEqual(said(at("17:40"), expected(at("18:52"))), ["waiting", "Taking longer than usual, now around 7 PM ET", "Ratings 7 PM ET"]);
  assert.deepEqual(said(at("18:32"), expected(at("18:52"))), ["waiting", "Taking longer than usual, now in about 30 min", "Ratings in 30 min"]);
  assert.equal(said(at("18:05"), expected(at("17:52")))![1], "Taking longer than usual, now in about 5 min");
  assert.equal(cardOf(state(expected(null)), at("17:51"))[2]![1], "Tue, 22 Dec · taking longer than usual, now around 7:20 PM ET");
  for (const none of [expected(at("17:52")), expected(null), expected(at("20:00"), TUE)]) assert.equal(said(at("18:10"), none)![1], "Taking longer than usual", "passed, not known, or of another evening");
  assert.equal(said(at("16:05"), { expected: { session: WED, ratings: at("20:41"), figures: null } })![1], "New ratings around 8:50 PM ET", "also without a usual time");
  assert.equal(said(at("21:00"), { expected: { session: WED, ratings: at("20:41"), figures: null } })![1], "Taking longer than usual");
  const morning = at("05:00", "2026-12-24");
  assert.equal(said(morning, expected(at("07:00", "2026-12-24")))![1], "Taking longer than usual, now around 7 AM ET", "not late while a time is known");
  assert.equal(said(morning, expected(at("04:00", "2026-12-24")))![1], "Ratings from Tue, Wed's are late");
});

test("a time that the host no longer names is kept only where it has passed", () => {
  const known = { session: WED, ratings: at("20:00"), figures: null };
  assert.equal(passed(known, at("20:05")), known);
  assert.equal(passed(known, at("19:55")), null, "nobody knows any more");
  assert.equal(passed(null, at("20:05")), null);
});

test("the host's word is read only where all of it is as agreed", () => {
  assert.deepEqual(expectedOf("2026-12-24 1798142000000 -"), { session: "2026-12-24", ratings: 1798142000000, figures: null });
  for (const said of [null, "", "2026-12-24", "2026-12-24 soon -", "2026-12-24 1798142000000 - <b>", "24 Dec 1798142000000 -"]) assert.equal(expectedOf(said), null, `${said}`);
});

test("a newer night is asked for often only from shortly before its time, for an hour", () => {
  const near = (time: string, more: Partial<State> = {}) => isNear(state({ times, ...more }), at(time));
  assert.deepEqual(["16:05", "17:24", "17:25", "18:29", "18:30", "11:00"].map((time) => near(time)), [false, false, true, true, false, false]);
  assert.equal(near("17:30", { day: WED }), false, "it's there");
  assert.equal(near("17:30", { times: undefined }), false);
  const expected = { session: WED, ratings: at("20:00"), figures: null };
  assert.deepEqual(["17:45", "19:55", "20:15", "20:55", "21:00"].map((time) => near(time, { expected })), [false, true, true, true, false], "by the new time where it slips, also once that has passed");
});

test("once the evening's first round is there, the page looks often around the later ones", () => {
  const near = (now: number, ratings: number | null, figures: number | null, more: Partial<State> = {}) => isNear(state({ day: WED, times, expected: { session: WED, ratings, figures }, ...more }), now);
  const second = at("17:15"), third = at("20:30");
  assert.deepEqual(["16:40", "17:09", "17:10", "18:14", "18:15", "20:24", "20:25", "21:29", "21:30"].map((time) => near(at(time), second, third)), [false, false, true, true, false, false, true, true, false]);
  assert.equal(near(at("17:20"), null, third), false, "the second is there");
  assert.equal(near(at("20:40"), null, null), false, "nothing more is to come");
  assert.equal(near(at("17:20"), second, third, { expected: { session: TUE, ratings: second, figures: third } }), false, "another evening's");
  assert.equal(near(at("17:20"), second, third, { expected: null }), false);
  assert.equal(near(at("10:00", "2026-12-24"), at("10:00", "2026-12-24"), null), false, "not while there is trading");
  assert.equal(near(at("20:30"), null, third, { day: TUE }), true, "where the first two failed, the third brings the ratings");
});
