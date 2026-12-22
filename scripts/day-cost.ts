// What a day costs online, beside what the host gives for nothing. The habits are estimates of a heavy
// day, not measurements; the way the page asks is what we decide.
//   node scripts/day-cost.ts
import { HOST } from "./goals.ts";

/** One person's heavy day. */
export const HABITS = {
  minutesOpen: 480,
  /** The minutes of regular trading, all of them with the page open. */
  minutesTrading: 390,
  /** Different stocks looked at. */
  stocks: 100,
  /** Times the rows in view change so that live prices are asked for at once. */
  scrolls: 50,
  /** Changes to lists, notes, lines and the like. */
  changes: 50,
  /** Everything the person keeps, and how often a browser asks for all of it. */
  things: 500,
  wholeLoads: 2,
  /** Long histories, minutes and news opened, and signing in. */
  others: 60,
  alerts: 20,
};

export interface Way {
  /** Whether the page asks for prices while the market is closed, only to be told so. */
  pricesWhenClosed: boolean;
  /** Whether the answer with live prices also says that something of the person's own has changed. */
  changesWithPrices: boolean;
  /** Files with prices fetched for each stock looked at: its own, and the next one's ahead. */
  filesPerStock: number;
}
export const PLANNED: Way = { pricesWhenClosed: false, changesWithPrices: true, filesPerStock: 2 };
export const AS_TODAY: Way = { pricesWhenClosed: true, changesWithPrices: false, filesPerStock: 2 };

/** Rows looked at to know who is asking: the session and the person. */
const WHO = 2;
/** The row itself and an entry in each of two indexes. */
const PER_WRITE = 3;

export interface Cost { calls: number; rowsRead: number; rowsWritten: number }

/** A day of so many people. Reading by an index is taken for granted: a scan would cost the whole table each time. */
export function dayCost(people: number, way: Way, habits = HABITS): Cost {
  const h = habits, closed = h.minutesOpen - h.minutesTrading;
  const prices = h.minutesTrading + (way.pricesWhenClosed ? closed : 0) + h.stocks + h.scrolls;
  const own = way.changesWithPrices ? closed : h.minutesOpen;
  const calls = prices + own + h.changes + h.stocks * way.filesPerStock + h.others;
  const asksForChanges = own + (way.changesWithPrices ? h.minutesTrading : 0);
  return {
    // Alerts are checked once a minute for everybody together.
    calls: people * calls + h.minutesTrading,
    rowsRead: people * (calls * WHO + asksForChanges + h.wholeLoads * h.things + h.minutesTrading * h.alerts),
    rowsWritten: people * (h.changes + h.alerts) * PER_WRITE,
  };
}

/** Each part of the cost as a share of what is free. */
export const shares = (cost: Cost): Cost => ({
  calls: cost.calls / HOST.calls, rowsRead: cost.rowsRead / HOST.rowsRead, rowsWritten: cost.rowsWritten / HOST.rowsWritten,
});

if (import.meta.main) {
  const cell = (n: number, share: number) => `${n.toLocaleString("en-US")} (${(100 * share).toFixed(1)}%)`;
  console.log("| | People | Function calls | Rows read | Rows written |\n|---|---|---|---|---|");
  for (const [name, way] of [["As the page asks today", AS_TODAY], ["As planned", PLANNED]] as const) {
    for (const people of [1, 10, 50]) {
      const cost = dayCost(people, way), of = shares(cost);
      console.log(`| ${name} | ${people} | ${cell(cost.calls, of.calls)} | ${cell(cost.rowsRead, of.rowsRead)} | ${cell(cost.rowsWritten, of.rowsWritten)} |`);
    }
  }
}
