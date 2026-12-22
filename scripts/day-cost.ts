// What a day costs online, beside what the host gives for nothing, and how many people fit in. The habits
// are estimates, not measurements; the way the page asks is what we decide.
//   node scripts/day-cost.ts
import { HOST } from "./goals.ts";

/** One person's day. */
export interface Habits {
  /** With the page in view, and how many of these minutes the market is open. */
  minutesOpen: number;
  minutesTrading: number;
  /** Different stocks looked at. */
  stocks: number;
  /** Times the rows in view change, so that live prices are asked for at once. */
  scrolls: number;
  /** Changes to lists, notes, lines and the like. */
  changes: number;
  /** Everything the person keeps, and how often a browser asks for all of it. */
  things: number;
  wholeLoads: number;
  /** The files of the first page, signing in, long histories, minutes and news. */
  others: number;
  alerts: number;
}

export const HEAVY: Habits = { minutesOpen: 480, minutesTrading: 390, stocks: 100, scrolls: 50, changes: 50, things: 500, wholeLoads: 2, others: 60, alerts: 20 };
export const ORDINARY: Habits = { minutesOpen: 40, minutesTrading: 30, stocks: 15, scrolls: 5, changes: 5, things: 50, wholeLoads: 1, others: 10, alerts: 5 };

export interface Way {
  /** Whether the page asks for prices while the market is closed, only to be told so. */
  pricesWhenClosed: boolean;
  /** Whether a stock that wasn't among the rows in view is asked for at once, rather than with the next minute. */
  pricesPerStock: boolean;
  /** Minutes between two questions for changes to the person's own things. */
  ownEvery: number;
  /** Files fetched for each stock looked at: its own, and now and then one ahead that isn't opened. */
  filesPerStock: number;
  /** Whether the check of the alerts marks each one it has looked at, and reads all of them each time. */
  eachAlert: boolean;
}
export const PLANNED: Way = { pricesWhenClosed: false, pricesPerStock: false, ownEvery: 5, filesPerStock: 1.2, eachAlert: false };
export const AS_TODAY: Way = { pricesWhenClosed: true, pricesPerStock: true, ownEvery: 1, filesPerStock: 1.2, eachAlert: false };

/** Checks of all alerts in a trading day, one a minute. */
const CHECKS = 390;
/** Rows looked at to know who is asking, where a signed ticket isn't enough: the session and the person. */
const WHO = 2;
/** The row itself and an entry in each of two indexes. */
const PER_WRITE = 3;
/** Keeping something goes through the person's things twice, for the limits. */
const PER_CHANGE = 2;

export interface Cost { calls: number; rowsRead: number; rowsWritten: number }

/** A day of so many people alike. Reading by an index is taken for granted: a scan would cost the whole table each time. */
export function dayCost(people: number, way: Way, habits: Habits): Cost {
  const h = habits, alerts = people * h.alerts;
  const prices = h.minutesTrading + (way.pricesWhenClosed ? h.minutesOpen - h.minutesTrading : 0) + (way.pricesPerStock ? h.stocks : 0) + h.scrolls;
  const own = h.minutesOpen / way.ownEvery, files = h.stocks * way.filesPerStock;
  const asked = own + h.changes + h.others;
  // Each stock opened is counted for its person, so that nobody fetches the whole store.
  const counted = files;
  return {
    calls: Math.round(people * (prices + files + asked)) + CHECKS,
    rowsRead: Math.round(people * (asked * WHO + own + h.changes * h.things * PER_CHANGE + h.wholeLoads * h.things + counted))
      + (way.eachAlert ? CHECKS * alerts : CHECKS + people * h.alerts),
    rowsWritten: Math.round(people * (h.changes * PER_WRITE + counted * 2)) + CHECKS * (way.eachAlert ? alerts : 1),
  };
}

/** Each part of the cost as a share of what is free. */
export const shares = (cost: Cost): Cost => ({
  calls: cost.calls / HOST.calls, rowsRead: cost.rowsRead / HOST.rowsRead, rowsWritten: cost.rowsWritten / HOST.rowsWritten,
});

/** How many people fit into that share of a free day. */
export function peopleWithin(share: number, way: Way, habits: Habits): number {
  let people = 0;
  for (let step = 1 << 20; step >= 1; step /= 2) {
    if (Object.values(shares(dayCost(people + step, way, habits))).every((s) => s <= share)) people += step;
  }
  return people;
}

if (import.meta.main) {
  const cell = (n: number, share: number) => `${n.toLocaleString("en-US")} (${(100 * share).toFixed(1)}%)`;
  for (const [name, way] of [["As the page asks today", AS_TODAY], ["As planned", PLANNED]] as const) {
    for (const [day, habits] of [["a heavy day", HEAVY], ["an ordinary day", ORDINARY]] as const) {
      console.log(`\n${name}, ${day}: ${peopleWithin(0.5, way, habits)} people take half of what is free, ${peopleWithin(1, way, habits)} all of it.\n`);
      console.log("| People | Function calls | Rows read | Rows written |\n|---|---|---|---|");
      for (const people of [1, 10, 100, 1000]) {
        const cost = dayCost(people, way, habits), of = shares(cost);
        console.log(`| ${people} | ${cell(cost.calls, of.calls)} | ${cell(cost.rowsRead, of.rowsRead)} | ${cell(cost.rowsWritten, of.rowsWritten)} |`);
      }
    }
  }
}
