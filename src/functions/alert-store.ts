// What the check of the alerts reads and writes, once a minute for everybody. An alert is one of its
// person's things; once met, it says so itself, and the page gets that as any other change.
import { rows, type Database, type Statement } from "./d1.ts";
import { keep, STALE } from "./own.ts";
import { Refused } from "./refused.ts";
import { newYork, OPENS } from "../shared/calendar.ts";
import { phaseAt, settledAt } from "../shared/live.ts";

/** What an alert waits for, as `shared/alert-check.ts` wants it. */
interface Watched {
  symbol: string;
  kind: "price" | "sma50" | "sma200";
  above: boolean;
  target: number | null;
  /** When it was set or changed, in ms: what was before doesn't count. */
  since: number;
}
/** One not met yet, and whose it is. `value` is all that's kept of it, as of the change `changed`. */
export interface Waiting extends Watched { person: string; item: string; changed: number; value: Record<string, unknown> }
/** `at` in ms. */
export interface Met { at: number; price: number; level: number }

/** What the page calls a kind, and what it is to the check: a buy point is a price once it's set. */
const KINDS = new Map<unknown, Watched["kind"]>([["price", "price"], ["pivot", "price"], ["sma50", "sma50"], ["sma200", "sma200"]]);
const isNumber = (x: unknown) => typeof x === "number" && Number.isFinite(x);

/** Null for what isn't an alert that can be checked: anybody can send anything, and one mustn't stop everybody's. */
function watched(value: Record<string, unknown>, changed: number): Watched | null {
  const { symbol, above, target, since } = value, kind = KINDS.get(value.kind);
  const known = typeof symbol === "string" && /^[\^A-Z][A-Z0-9.$-]{0,14}$/.test(symbol);
  if (!known || !kind || typeof above !== "boolean" || (kind === "price" && !(isNumber(target) && Number(target) > 0))) return null;
  // A page whose clock is ahead would leave out the time until then.
  return { symbol, kind, above, target: isNumber(target) ? Number(target) : null, since: isNumber(since) ? Math.min(Number(since), changed) : changed };
}

/** `version` is another one after any change to any alert: until then those read before still hold. */
export async function alertChecks(db: Database): Promise<{ version: number; checked: number }> {
  const [row] = await rows(db, "SELECT version, checked FROM alert_checks WHERE id = 1");
  return { version: Number(row!.version), checked: Number(row!.checked) };
}

/** Prices have been compared up to `at`. The one row that each check writes. */
export async function saveChecked(db: Database, at: number): Promise<void> {
  await rows(db, "UPDATE alert_checks SET checked = max(checked, ?1) WHERE id = 1", at);
}

/** How long the check of each minute may be missing before the page says so, in ms. */
const LATE = 5 * 60_000;

/** Since when alerts should have been checked and haven't, in ms, by when they last were; null while all is well. */
export function uncheckedSince(checked: number, now = Date.now()): number | null {
  const by = now - LATE, phase = phaseAt(by);
  if (phase === "closed" || checked >= (phase === "after" ? settledAt(by) : by)) return null;
  // On an earlier day all was well: it's this one that is missing from its beginning.
  return Math.max(checked, Math.floor(by / 60_000 - newYork(by).minutes + OPENS) * 60_000);
}

export async function waitingAlerts(db: Database): Promise<Waiting[]> {
  const found = await rows(db, `SELECT person, item, changed, value FROM own INDEXED BY own_alerts
    WHERE kind = 'alert' AND value IS NOT NULL AND json_extract(value, '$.met') IS NULL`);
  return found.flatMap((r) => {
    const value = JSON.parse(String(r.value)) as Record<string, unknown>, changed = Number(r.changed), what = watched(value, changed);
    return what ? [{ ...what, person: String(r.person), item: String(r.item), changed, value }] : [];
  });
}

/**
 * Marks an alert as met. False if it was changed or deleted since it was read, or is met already: then
 * nobody is to be told, so what tells them goes in `also`, into the same batch.
 */
export async function markMet(db: Database, { person, item, value, changed }: Waiting, met: Met, now = Date.now(), also?: (stamp: string) => Statement[]): Promise<boolean> {
  try {
    await keep(db, person, { kind: "alert", item, value: { ...value, met } }, { now, seen: changed, anyway: true, also });
    return true;
  } catch (error) {
    if (error instanceof Refused && (error.message === STALE || error.status === 401)) return false;
    throw error;
  }
}
