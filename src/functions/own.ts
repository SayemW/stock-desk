// What each person keeps, in the host's database. Nobody looks into the values, but for lists and alerts.
// The person stands in every statement by itself. `migrations/0002_own.sql` has the tables.
import { rows, type Database, type Row, type Statement } from "./d1.ts";
import { Refused } from "./refused.ts";

export const KINDS = ["screen", "star", "alert", "note", "lines", "flag", "layout", "arrangement", "setting", "part", "list"] as const;
export type Kind = (typeof KINDS)[number];

/** For one person, as the free host has 500 MB for all. */
export const LIMITS = {
  /** Characters of an item's name, and of its value as JSON. */
  name: 200, value: 64_000,
  /** Of an alert: everybody's are read together, so none may be long, or so deep that the database can't read it. */
  alert: 500,
  /** Characters of all values, and items of a kind. */
  all: 500_000, items: 500,
  /** Marks of deleted items. Half of them go when there are more. */
  marks: 500,
};
const FEWER: Partial<Record<Kind, number>> = { alert: 100, list: 50 };
/** In a list. */
export const MOST_STOCKS = 500;
export const most = (kind: Kind) => FEWER[kind] ?? LIMITS.items;

export interface Given { kind: unknown; item: unknown; value: unknown }
interface Kept { kind: Kind; item: string; text: string }
export interface Changes {
  /** To ask with the next time, as `since`. */
  now: number;
  /** These are all there are, not only what changed. */
  whole: boolean;
  items: { kind: Kind; item: string; value: unknown; changed: number }[];
}

/** Lists are the one thing that is also changed here, so they have to be what they say. */
function isList(item: string, value: unknown): boolean {
  const { name, symbols } = value as { name?: unknown; symbols?: unknown };
  return /^\d{1,15}$/.test(item) && typeof name === "string" && Array.isArray(symbols) && symbols.length <= MOST_STOCKS && symbols.every((s) => typeof s === "string");
}

/** What was sent, in the shape it's kept in; an error for anything else. */
export function checked({ kind, item, value }: Given, anyway = false): Kept {
  if (!KINDS.includes(kind as Kind)) throw new Refused(404, "Nothing of that kind is kept");
  if (typeof item !== "string" || !item || item.length > LIMITS.name) throw new Refused(400, `A name has 1 to ${LIMITS.name} characters`);
  if (value === null || value === undefined) throw new Refused(400, "There is nothing to keep");
  if (kind === "list" && !isList(item, value)) throw new Refused(400, "This is no list of stocks");
  const text = JSON.stringify(value);
  if (text.length > (kind === "alert" && !anyway ? LIMITS.alert : LIMITS.value)) throw new Refused(413, "This is too long to be kept");
  return { kind: kind as Kind, item, text };
}

const OLD = `(SELECT count(*) AS there, count(value) AS live, coalesce(sum(size), 0) AS size, coalesce(max(changed), 0) AS changed
  FROM own WHERE person = ?1 AND kind = ?2 AND item = ?3) AS old`;
/** `by` is what the item adds to its kind's count. */
const SUMS = (by: string) => `changed = max(?4, own_people.changed + 1), stamp = ?5, size = own_people.size + ?6 - old.size,
  counts = json_set(counts, '$.' || ?2, coalesce(json_extract(counts, '$.' || ?2), 0) + ${by})`;

/**
 * Lets a change in if it's within the limits, and adds it to the sums. A thing that gets no longer always
 * fits. With ?9, only if the item was last changed then; 0 for one that mustn't be there.
 */
const LET_IN = `UPDATE own_people SET ${SUMS("1 - old.live")}, marks = marks - (old.there - old.live) FROM ${OLD}
  WHERE person = ?1 AND (?6 <= old.size OR own_people.size + ?6 - old.size <= ?7)
    AND (old.live = 1 OR coalesce(json_extract(counts, '$.' || ?2), 0) < ?8) AND (?9 IS NULL OR old.changed = ?9)
  RETURNING changed`;
const STAMPED = "FROM own_people WHERE person = ?1 AND stamp = ?2";
const WRITE = `INSERT INTO own (person, kind, item, changed, size, value) SELECT person, ?3, ?4, changed, ?5, ?6 ${STAMPED}
  ON CONFLICT (person, kind, item) DO UPDATE SET changed = excluded.changed, size = excluded.size, value = excluded.value`;
const ALERTS_CHANGED = `UPDATE alert_checks SET version = version + 1 WHERE id = 1 AND EXISTS (SELECT 1 ${STAMPED})`;
export const SUMS_NOW = "SELECT changed, forgotten, size, counts, marks FROM own_people WHERE person = ?1";
const ITEM_NOW = "SELECT changed, value IS NOT NULL AS live FROM own WHERE person = ?1 AND kind = ?2 AND item = ?3";

const countOf = (sums: Row, kind: Kind) => (JSON.parse(String(sums.counts)) as Partial<Record<Kind, number>>)[kind] ?? 0;
export const NOBODY = () => new Refused(401, "Please sign in.");
export const STALE = "This was changed elsewhere in the meantime";

/** Why a change wasn't let in. Asked afterwards, so in a race it may say another reason than the true one. */
async function reason(db: Database, person: string, { kind, item }: Kept, seen: number | null): Promise<Refused> {
  const [sums, there] = await db.batch<Row>([db.prepare(SUMS_NOW).bind(person), db.prepare(ITEM_NOW).bind(person, kind, item)]);
  if (!sums!.results[0]) return NOBODY();
  if (seen !== null && Number(there!.results[0]?.changed ?? 0) !== seen) return new Refused(409, STALE);
  const full = !there!.results[0]?.live && countOf(sums!.results[0], kind) >= most(kind);
  return new Refused(413, full ? `No more than ${most(kind)} of a kind can be kept. Delete some first.` : "There is no more room. Delete something first.");
}

interface How {
  now?: number;
  /** Only if it was last changed then; 0 for one that's new. */
  seen?: number | null;
  /** Also if it's too long. */
  anyway?: boolean;
  /** What else goes into the same batch. It has to look for `stamp` in `own_people`, which is there only if the change was let in. */
  also?: (stamp: string) => Statement[];
}

/** Keeps one item, in place of what it was. */
export async function keep(db: Database, person: string, given: Given, { now = Date.now(), seen = null, anyway = false, also = () => [] }: How = {}): Promise<{ changed: number }> {
  const kept = checked(given, anyway), { kind, item, text } = kept, stamp = crypto.randomUUID();
  const [sums] = await db.batch<Row>([
    db.prepare(LET_IN).bind(person, kind, item, now, stamp, text.length, anyway ? Number.MAX_SAFE_INTEGER : LIMITS.all, most(kind), seen),
    db.prepare(WRITE).bind(person, stamp, kind, item, text.length, text),
    ...(kind === "alert" ? [db.prepare(ALERTS_CHANGED).bind(person, stamp)] : []),
    ...also(stamp),
  ]);
  const done = sums!.results[0];
  if (!done) throw await reason(db, person, kept, seen);
  return { changed: Number(done.changed) };
}

const LET_GO = `UPDATE own_people SET ${SUMS("-1")}, marks = marks + 1 FROM ${OLD} WHERE person = ?1 AND old.live = 1 RETURNING changed, marks`;
const MARK = `UPDATE own SET (changed, size, value) = (SELECT changed, 0, NULL ${STAMPED})
  WHERE person = ?1 AND kind = ?3 AND item = ?4 AND EXISTS (SELECT 1 ${STAMPED})`;

/** Lets go of the older half of the marks. A browser that last asked before then has to be told everything. */
export async function forgetMarks(db: Database, person: string) {
  const [middle] = await rows(db, "SELECT changed FROM own WHERE person = ?1 AND value IS NULL ORDER BY changed DESC LIMIT 1 OFFSET ?2", person, LIMITS.marks / 2);
  if (!middle) return;
  const until = middle.changed!;
  await db.batch<Row>([
    db.prepare(`UPDATE own_people SET forgotten = max(forgotten, ?2),
      marks = marks - (SELECT count(*) FROM own WHERE person = ?1 AND value IS NULL AND changed <= ?2) WHERE person = ?1`).bind(person, until),
    db.prepare("DELETE FROM own WHERE person = ?1 AND value IS NULL AND changed <= ?2").bind(person, until),
  ]);
}

/** Deletes one item, and leaves a mark, or another browser would bring it back. */
export async function drop(db: Database, person: string, kind: string, item: string, now = Date.now()): Promise<{ changed: number }> {
  const stamp = crypto.randomUUID();
  const [sums] = await db.batch<Row>([
    db.prepare(LET_GO).bind(person, kind, item, now, stamp, 0),
    db.prepare(MARK).bind(person, stamp, kind, item),
    ...(kind === "alert" ? [db.prepare(ALERTS_CHANGED).bind(person, stamp)] : []),
  ]);
  const done = sums!.results[0];
  // Gone already, perhaps by another browser.
  if (!done) return { changed: await latest(db, person) };
  if (Number(done.marks) > LIMITS.marks) await forgetMarks(db, person);
  return { changed: Number(done.changed) };
}

async function latest(db: Database, person: string): Promise<number> {
  const [sums] = await rows(db, SUMS_NOW, person);
  if (!sums) throw NOBODY();
  return Number(sums.changed);
}

/** A time that hasn't been given out yet is from before a copy was put back; then, or after marks went, it's all there is. */
const SINCE = `SELECT o.kind, o.item, o.value, o.changed FROM own_people p JOIN own o ON o.person = p.person
  WHERE p.person = ?1 AND o.changed > iif(?2 > p.changed OR ?2 < p.forgotten, 0, ?2)`;

/** What changed after `since`, oldest first; everything where that can't be told, or without it. */
export async function changes(db: Database, person: string, since = 0): Promise<Changes> {
  // Mostly nothing has, and then it's one row read.
  if (since && since === await latest(db, person)) return { now: since, whole: false, items: [] };
  const [sums, found] = await db.batch<Row>([db.prepare(SUMS_NOW).bind(person), db.prepare(SINCE).bind(person, since)]);
  const state = sums!.results[0];
  if (!state) throw NOBODY();
  const now = Number(state.changed), whole = !since || since > now || since < Number(state.forgotten);
  const items = found!.results.filter((r) => !whole || r.value !== null).sort((a, b) => Number(a.changed) - Number(b.changed));
  return { now, whole, items: items.map(read) };
}

const read = (r: Row) => ({
  kind: r.kind as Kind, item: String(r.item), value: r.value === null ? null : JSON.parse(String(r.value)) as unknown, changed: Number(r.changed),
});

export interface Left { kind: Kind; item: string; why: "many" | "full" }

/** Those of `all` that were never here and fit, in their order, and those for which there is no room. */
function fitting(all: readonly Kept[], there: ReadonlySet<string>, sums: Row) {
  const counts = JSON.parse(String(sums.counts)) as Partial<Record<Kind, number>>, fits: Kept[] = [], left: Left[] = [], seen = new Set(there);
  let size = Number(sums.size);
  for (const one of all) {
    const { kind, item, text } = one, id = `${kind}/${item}`, count = counts[kind] ?? 0;
    if (seen.has(id)) continue;
    const why = count >= most(kind) ? "many" : size + text.length > LIMITS.all ? "full" : null;
    if (why) { left.push({ kind, item, why }); continue; }
    seen.add(id);
    fits.push(one);
    counts[kind] = count + 1;
    size += text.length;
  }
  return { fits, left, counts, size };
}

const TAKE_IN = "UPDATE own_people SET changed = max(?2, changed + 1), size = ?3, counts = ?4, stamp = ?5 WHERE person = ?1 AND changed = ?6 RETURNING changed";
export const WRITE_ALL = `INSERT INTO own (person, kind, item, changed, size, value)
  SELECT person, j.value ->> 0, j.value ->> 1, changed, j.value ->> 3, j.value ->> 2 FROM own_people, json_each(?3) j WHERE person = ?1 AND stamp = ?2`;

/** With its length, as the database counts characters in another way. */
const row = ({ kind, item, text }: Kept) => [kind, item, text, text.length];

/**
 * Takes along what a browser has: only what was never kept here, deleted things included. What there's
 * no room for is `left`, for the page to say so: it stays in the browser.
 */
export async function take(db: Database, person: string, items: readonly Given[], now = Date.now()): Promise<{ left: Left[] }> {
  const all = items.map((i) => checked(i));
  for (let attempt = 0; attempt < 3; attempt++) {
    const [sums, keys] = await db.batch<Row>([db.prepare(SUMS_NOW).bind(person), db.prepare("SELECT kind || '/' || item AS id FROM own WHERE person = ?1").bind(person)]);
    const before = sums!.results[0];
    if (!before) throw NOBODY();
    const { fits, left, counts, size } = fitting(all, new Set(keys!.results.map((r) => String(r.id))), before);
    if (!fits.length) return { left };
    const stamp = crypto.randomUUID();
    const [done] = await db.batch<Row>([
      // Not if another change came between: then what fits is worked out again.
      db.prepare(TAKE_IN).bind(person, now, size, JSON.stringify(counts), stamp, before.changed!),
      db.prepare(WRITE_ALL).bind(person, stamp, JSON.stringify(fits.map(row))),
      db.prepare(ALERTS_CHANGED).bind(person, stamp),
    ]);
    if (done!.results.length) return { left };
  }
  throw new Refused(409, STALE);
}

/** For the batch that makes an account, and nowhere else: without this nothing can be kept. */
export function startOwn(db: Database, person: string, first: readonly Given[] = [], now = Date.now()): Statement[] {
  const kept = first.map((f) => checked(f)), counts: Partial<Record<Kind, number>> = {}, stamp = crypto.randomUUID();
  for (const { kind } of kept) counts[kind] = (counts[kind] ?? 0) + 1;
  return [
    db.prepare("INSERT INTO own_people (person, changed, size, counts, stamp) VALUES (?1, ?2, ?3, ?4, ?5)")
      .bind(person, now, kept.reduce((sum, k) => sum + k.text.length, 0), JSON.stringify(counts), stamp),
    db.prepare(WRITE_ALL).bind(person, stamp, JSON.stringify(kept.map(row))),
  ];
}

/** For the batch that deletes an account. */
export const forgetOwn = (db: Database, person: string): Statement[] => [
  db.prepare("UPDATE alert_checks SET version = version + 1 WHERE id = 1 AND EXISTS (SELECT 1 FROM own WHERE person = ?1 AND kind = 'alert')").bind(person),
  db.prepare("DELETE FROM own WHERE person = ?1").bind(person),
  db.prepare("DELETE FROM own_people WHERE person = ?1").bind(person),
];
