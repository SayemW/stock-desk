import assert from "node:assert/strict";
import { test } from "node:test";
import { isComing } from "../src/web/day-volume.ts";

test("the day's volume is said to come from the close until the next morning", () => {
  const of = (night: string | null, time: string) => isComing(night, Date.parse(`2026-12-24T${time}:00-05:00`));
  const before = "2026-12-23-f1-0140", first = "2026-12-24-f1-1817-first";
  assert.deepEqual([of(before, "13:15"), of(first, "13:25"), of(`home-${before}`, "20:00")], [true, true, true]);
  assert.deepEqual([of("2026-12-24-f1-2020-early", "15:30"), of("2026-12-24-f1-2240", "18:00"), of("2026-12-24-f1-2240", "06:59")], [true, true, true]);
  assert.deepEqual([of(before, "07:00"), of(before, "12:00"), of(null, "14:00"), of("home-2026-12-24-x", "18:00")], [false, false, false, false]);
  assert.equal(isComing(first, Date.parse("2026-12-26T14:00:00-05:00")), false, "not on Saturday any more");
});
