import assert from "node:assert/strict";
import { test } from "node:test";
import { withoutUnsplit } from "../src/server/unsplit.ts";

const quarter = (start: string, end: string) => (filed: string, val: number) => ({ start, end, filed, val });
const spring = quarter("2020-04-01", "2020-06-30"), winter = quarter("2020-01-01", "2020-03-31"), autumn = quarter("2020-07-01", "2020-09-30");
const splits = [{ date: "2021-10-05", ratio: 3 }];

test("a figure that a report repeats without the split is left out, the restated ones stay", () => {
  // Intuitive Surgical's 2020, whose report of February 2022 gives the quarters as before its 3:1 split.
  const right = [winter("2020-04-17", 2.62), autumn("2020-10-19", 2.6), autumn("2021-10-20", 0.87)];
  assert.deepEqual(withoutUnsplit([...right, winter("2022-02-03", 2.62), autumn("2022-02-03", 2.6)], splits), right);
});

test("a repeat stays where the figure can have had the split in it already, or where no figure was put on the new shares", () => {
  // Filed first in the weeks before the split.
  const late = [winter("2020-04-17", 2.62), winter("2021-10-20", 0.87), spring("2021-09-20", 0.19), spring("2022-02-03", 0.19)];
  assert.deepEqual(withoutUnsplit(late, splits), late);
  // Nothing says that there was a split but Yahoo.
  const none = [winter("2020-04-17", 2.62), winter("2022-02-03", 2.62)];
  assert.deepEqual(withoutUnsplit(none, splits), none);
  // A cent is a cent before and after.
  const cent = [winter("2020-04-17", 2.62), winter("2021-10-20", 0.87), spring("2020-07-23", 0.01), spring("2022-02-03", 0.01)];
  assert.deepEqual(withoutUnsplit(cent, splits), cent);
});
