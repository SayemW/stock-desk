import assert from "node:assert/strict";
import { test } from "node:test";
import { beginsAt, closedAt, isHalfDay, isOpen, isSession, lastClosedSession, sessionBefore } from "../src/shared/calendar.ts";

const weekdaysOff = (year: number) => {
  const off: string[] = [];
  for (let t = Date.UTC(year, 0, 1); t < Date.UTC(year + 1, 0, 1); t += 86_400_000) {
    const d = new Date(t);
    const day = d.toISOString().slice(0, 10);
    if (d.getUTCDay() % 6 !== 0 && !isSession(day)) off.push(day.slice(5));
  }
  return off;
};

test("the exchange's holidays, with those that fall on a weekend", () => {
  assert.deepEqual(weekdaysOff(2026), ["01-01", "01-19", "02-16", "04-03", "05-25", "06-19", "07-03", "09-07", "11-26", "12-25"]);
  // New Year's Day 2022 was a Saturday, and wasn't kept; Christmas and Juneteenth fell on Sundays.
  assert.deepEqual(weekdaysOff(2022), ["01-17", "02-21", "04-15", "05-30", "06-20", "07-04", "09-05", "11-24", "12-26"]);
  assert.ok(!isSession("2025-01-09")); // mourning for Jimmy Carter
});

test("half days", () => {
  for (const day of ["2026-11-27", "2026-12-24", "2025-07-03", "2024-07-03"]) assert.ok(isHalfDay(day), day);
  for (const day of ["2026-07-02", "2026-07-03", "2021-12-24", "2022-12-24", "2026-12-23"]) assert.ok(!isHalfDay(day), day);
});

test("three years as the New York Stock Exchange itself lists them (nyse.com/trade/hours-calendars, read on 23 December 2026)", () => {
  const closed = [
    "2026-01-01", "2026-01-19", "2026-02-16", "2026-04-03", "2026-05-25", "2026-06-19", "2026-07-03", "2026-09-07", "2026-11-26", "2026-12-25",
    "2027-01-01", "2027-01-18", "2027-02-15", "2027-03-26", "2027-05-31", "2027-06-18", "2027-07-05", "2027-09-06", "2027-11-25", "2027-12-24",
    "2028-01-17", "2028-02-21", "2028-04-14", "2028-05-29", "2028-06-19", "2028-07-04", "2028-09-04", "2028-11-23", "2028-12-25",
  ];
  const short = ["2026-11-27", "2026-12-24", "2027-11-26", "2028-07-03", "2028-11-24"];
  const days: string[] = [];
  for (let t = Date.UTC(2026, 0, 1); t < Date.UTC(2029, 0, 1); t += 86_400_000) days.push(new Date(t).toISOString().slice(0, 10));
  const isWeekend = (day: string) => [0, 6].includes(new Date(day).getUTCDay());
  assert.deepEqual(days.filter((day) => !isWeekend(day) && !isSession(day)), closed);
  assert.deepEqual(days.filter(isSession).length, days.filter((day) => !isWeekend(day)).length - closed.length, "and never open on a weekend");
  assert.deepEqual(days.filter(isHalfDay), short);
});

test("open hours follow New York's clock through the year", () => {
  assert.ok(isOpen(Date.parse("2026-12-22T14:30:00Z")) && !isOpen(Date.parse("2026-12-22T14:29:59Z")));
  assert.ok(isOpen(Date.parse("2026-07-01T13:30:00Z")) && !isOpen(Date.parse("2026-07-01T20:00:00Z")));
  assert.ok(isOpen(Date.parse("2026-12-24T17:59:00Z")) && !isOpen(Date.parse("2026-12-24T18:00:00Z")));
  assert.ok(!isOpen(Date.parse("2026-12-25T16:00:00Z")));
});

test("the last session that is over", () => {
  assert.equal(lastClosedSession(Date.parse("2026-12-22T21:00:00Z")), "2026-12-22");
  assert.equal(lastClosedSession(Date.parse("2026-12-22T21:00:00Z"), 60), "2026-12-21");
  assert.equal(lastClosedSession(Date.parse("2026-12-24T18:00:00Z")), "2026-12-24");
  // After midnight UTC it is still the evening before in New York.
  assert.equal(lastClosedSession(Date.parse("2026-12-29T02:00:00Z")), "2026-12-28");
  assert.equal(lastClosedSession(Date.parse("2026-12-27T12:00:00Z")), "2026-12-24");
  assert.equal(sessionBefore("2026-01-02"), "2025-12-31");
});

test("days on the list end early too", () => {
  for (const day of ["1997-12-26", "1999-12-31", "2003-12-26"]) {
    assert.ok(isSession(day) && isHalfDay(day), day);
    assert.equal(new Date(closedAt(day)).toISOString(), `${day}T18:00:00.000Z`);
    assert.ok(isOpen(closedAt(day) - 1) && !isOpen(closedAt(day)), day);
    assert.equal(lastClosedSession(closedAt(day)), day);
  }
  assert.equal(new Date(closedAt("2002-12-26")).toISOString(), "2002-12-26T21:00:00.000Z");
});

test("the moment of the close, in winter, in summer and on a half day", () => {
  const iso = (day: string) => new Date(closedAt(day)).toISOString();
  assert.deepEqual(["2026-12-22", "2026-07-01", "2026-12-24"].map(iso), ["2026-12-22T21:00:00.000Z", "2026-07-01T20:00:00.000Z", "2026-12-24T18:00:00.000Z"]);
});

test("a day begins at New York's midnight, also when the clocks change", () => {
  const begins = (day: string) => new Date(beginsAt(day)).toISOString();
  assert.deepEqual(["2026-07-01", "2026-12-22", "2026-03-08", "2026-03-09", "2026-11-01", "2026-11-02"].map(begins), [
    "2026-07-01T04:00:00.000Z", "2026-12-22T05:00:00.000Z", "2026-03-08T05:00:00.000Z", "2026-03-09T04:00:00.000Z", "2026-11-01T04:00:00.000Z", "2026-11-02T05:00:00.000Z",
  ]);
});
