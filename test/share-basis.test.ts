// Adjusted figures from before and after a split have to be on the same shares.
import assert from "node:assert/strict";
import { test } from "node:test";
import { onSameShares } from "../src/shared/share-basis.ts";

const row = (quarter: string, filed: string, now: number | null, before: number | null) => ({ quarter, filed, adjusted: { now, before } });
const splits = [{ date: "2026-01-02", ratio: 2 }];
const older = [row("2025-09-30", "2025-10-20", 0.5, 0.45), row("2025-06-30", "2025-07-20", 0.6, 0.5)];

test("figures that fit across a split stay, also where one is a little off or the company sold a part", () => {
  const all = { rows: [row("2026-09-30", "2026-10-20", 0.7, 0.51), row("2026-06-30", "2026-07-20", 0.9, 0.11)], older, years: [] };
  assert.deepEqual(onSameShares(splits, all), { ...all, isOff: false });
});

test("where a split was counted twice, all from before it is left out, and so is a growth over that time", () => {
  const all = { rows: [row("2026-09-30", "2026-10-20", 1.1, 1), row("2026-06-30", "2026-07-20", 1.3, 1.2)], older, years: [row("2024-12-31", "2025-01-30", 2, 1.8)] };
  assert.deepEqual(onSameShares(splits, all), { rows: all.rows, older: [], years: [], isOff: true });
  // Listed on two days by Yahoo, it's still one.
  assert.equal(onSameShares([...splits, { date: "2026-01-03", ratio: 2 }], all).isOff, true);
});

test("where one release alone has the year before on the old shares, only that is left out", () => {
  const good = row("2026-06-30", "2026-07-20", 0.8, 0.6), bad = row("2026-09-30", "2026-10-20", 0.7, 1);
  assert.deepEqual(onSameShares(splits, { rows: [bad, good], older, years: [] }), { rows: [row("2026-09-30", "2026-10-20", 0.7, null), good], older, years: [], isOff: false });
});

test("a figure of nothing, one with the other sign and cents say nothing of the shares", () => {
  const all = { rows: [row("2026-09-30", "2026-10-20", 0.7, -1), row("2026-06-30", "2026-07-20", 0.8, 0)], older, years: [] };
  assert.deepEqual(onSameShares(splits, all), { ...all, isOff: false });
  const cents = { rows: [row("2026-09-30", "2026-10-20", 0.02, 0.02)], older: [row("2025-09-30", "2025-10-20", 0.01, null)], years: [] };
  assert.deepEqual(onSameShares(splits, cents), { ...cents, isOff: false });
});
