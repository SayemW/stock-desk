// When the next evening's data can be expected, by when the last nights went online: the host keeps that for its last uploads.
import { existsSync, readFileSync } from "node:fs";
import { closedAt } from "../src/shared/calendar.ts";
import { EARLY } from "../src/shared/ready.ts";
import type { DataTimes } from "../src/shared/types.ts";

/** A night's name and when it went online. */
export interface Sent { name: string; at: number }

/** So many of the last evenings count, and with fewer than these the time is the one that was worked out beforehand. */
const EVENINGS = 5, ENOUGH = 3;
/** One that came later, in minutes after the close, was made up for later. */
const MOST = 6 * 60;
/**
 * Worked out before any was measured. With the kept history the ratings come early and the figures once SEC's part is done;
 * without it all comes at once.
 */
const EXPECTED = { short: { ratings: 110, figures: 195 }, long: { ratings: 240, figures: 240 } };

/** The middle one of the last evenings, or `expected` while there are too few. */
function middle(all: readonly { day: string; minutes: number }[], expected: number): number {
  const last = all.toSorted((a, b) => b.day.localeCompare(a.day)).slice(0, EVENINGS).map((e) => e.minutes).sort((a, b) => a - b);
  return last.length < ENOUGH ? expected : last[Math.floor(last.length / 2)]!;
}

/** Of each session the first early night and the first whole one, as later ones were made once more. In minutes after the close. */
function firsts(nights: readonly Sent[]) {
  const early = new Map<string, number>(), whole = new Map<string, number>();
  for (const { name, at } of nights.toSorted((a, b) => a.at - b.at)) {
    const day = /^\d{4}-\d\d-\d\d(?=-)/.exec(name)?.[0], minutes = day && Math.round((at - closedAt(day)) / 60_000), into = name.endsWith(EARLY) ? early : whole;
    if (day && minutes && minutes > 0 && minutes <= MOST && !into.has(day)) into.set(day, minutes);
  }
  return { early, whole };
}

/** `isShort`: whether the next evening goes on from the kept history. Only evenings that went the same way count. */
export function timesOf(nights: readonly Sent[], isShort: boolean): DataTimes {
  const { early, whole } = firsts(nights), list = (from: ReadonlyMap<string, number>) => [...from].map(([day, minutes]) => ({ day, minutes }));
  const same = list(whole).filter(({ day }) => early.has(day) === isShort);
  if (isShort) return { ratings: middle(list(early), EXPECTED.short.ratings), figures: middle(same, EXPECTED.short.figures) };
  return { ratings: middle(same, EXPECTED.long.ratings), figures: middle(same, EXPECTED.long.figures) };
}

/** What night-due.ts left; nothing where it couldn't be had, as a night doesn't fail for it. */
export function loadSent(file: string | undefined): Sent[] | null {
  return file && existsSync(file) ? JSON.parse(readFileSync(file, "utf8")) as Sent[] : null;
}
