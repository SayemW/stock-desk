// Asks once a minute whether levels have been reached, and keeps which were. Where the server does that
// by itself, it only knows since when it hasn't.
import { isGroup } from "../shared/industry.ts";
import { watchedOf, type CheckAnswer, type StockAlert } from "../shared/alerts.ts";
import { phaseAt, settledAt } from "../shared/live.ts";
import { post } from "./api.ts";
import type { Own } from "./own.ts";

const OPENED = Date.now(), MINUTE = 60_000;
/** So long after its end Yahoo has a minute with its high and low (39 of 40 on 23 December 2026, but only 29 after 6 s); a price that only touched a level shows by those. */
const SETTLED = 20_000;

/** How long until the next check, in ms: once a minute, when the one before is known. Never two for the same minute, as a timer can come a little early. */
export const untilCheck = (now: number) => {
  const wait = MINUTE - ((now - SETTLED) % MINUTE);
  return wait < 1000 ? wait + MINUTE : wait;
};

/** Those from before it was kept when an alert was set count from when the page was opened: the same at each reading. */
export const begun = (all: readonly StockAlert[]): StockAlert[] => all.map((a) => (a.since || a.met ? a : { ...a, since: OPENED }));

export interface Shelf {
  /** The alerts as they are kept, also by another tab; null if that can't be read. */
  read(): StockAlert[] | null;
  all(): StockAlert[];
  /** Holds them without writing. */
  hold(next: StockAlert[]): void;
  keep(next: StockAlert[]): void;
  changed(): void;
  checking(): Own["checking"];
}

const ask = (alerts: StockAlert[]) => post<CheckAnswer>("alert-check", { alerts: alerts.map(watchedOf) });

export function makeChecker(shelf: Shelf, send = ask, clock = Date.now) {
  const opened = clock();
  /** When a check last went through for all; 0 before the first, which looks through the day so far. */
  let checked = 0;
  let failing = false;

  /** While the market trades, and in the evening once more for what was missed. */
  const due = (now: number) => {
    const phase = phaseAt(now);
    return phase === "open" || (phase === "after" && checked < settledAt(now));
  };

  return {
    /** Since when alerts haven't been checked, in ms; null while all is well. */
    unchecked() {
      const by = shelf.checking();
      return by?.page === false ? by.unchecked : failing ? checked || opened : null;
    },
    /** The alerts met since the last time, each only once. */
    async check(): Promise<StockAlert[]> {
      const now = clock(), kept = shelf.checking()?.page && due(now) ? shelf.read() : null;
      if (!kept) return [];
      shelf.hold(begun(kept));
      // A group has no price within the day, and the server refuses all alerts over one it doesn't know.
      const waiting = shelf.all().filter((a) => !a.met && !isGroup(a.symbol));
      const answer = waiting.length ? await send(waiting).catch(() => null) : { met: [], failed: [], unknown: [] };
      failing = !answer || answer.failed.length > 0;
      if (!failing) checked = now;
      const reached = new Map(answer?.met.map(({ alert, ...met }) => [waiting[alert], met]));
      const met: StockAlert[] = [];
      // One that was removed or set anew while the answer was on its way isn't among them any more.
      const next = shelf.all().map((a) => {
        const how = reached.get(a), one = how ? { ...a, met: how } : a;
        if (how) met.push(one);
        return one;
      });
      if (met.length || next.some((a, i) => a !== kept[i])) shelf.keep(next);
      shelf.changed();
      return met;
    },
  };
}
