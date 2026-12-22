// Many changes to a person's things in one request, as when 200 stocks get a flag at once: one write of the sums
// and one of the things, whatever their number.
import type { Database, Row } from "./d1.ts";
import { checked, forgetMarks, type Given, type Kind, LIMITS, most, NOBODY, STALE, SUMS_NOW, WRITE_ALL } from "./own.ts";
import { Refused } from "./refused.ts";

/** `text` is null for one that is deleted. */
interface Wanted { kind: Kind; item: string; text: string | null }
export interface LeftOut { kind: Kind; item: string; error: string }
/** `same`: with this very value already. */
interface There { size: number; live: boolean; same: boolean }

/** Of one request. All of us share the rows written in a day, and the time of a call is short. */
export const AT_ONCE = 1000;

/** CROSS, or the database goes through all the person's things for each of these. */
export const THERE = `SELECT o.kind, o.item, o.size, o.value IS NOT NULL AS live, o.value = j.value ->> 2 AS same
  FROM json_each(?2) j CROSS JOIN own o ON o.person = ?1 AND o.kind = j.value ->> 0 AND o.item = j.value ->> 1`;
const SUMS = `UPDATE own_people SET changed = max(?2, changed + 1), size = ?3, counts = ?4, marks = ?5, stamp = ?6
  WHERE person = ?1 AND changed = ?7 RETURNING changed`;

function wantedOf(given: Given): Wanted {
  // The check of the alerts has to hear of each, which keep() and drop() see to; and lists have requests of their own.
  if (given.kind === "alert" || given.kind === "list") throw new Refused(400, "These are changed one at a time");
  // A name that can't be kept can't be deleted either.
  if (given.value === null) return { ...checked({ ...given, value: true }), text: null };
  return checked(given);
}
const idOf = ({ kind, item }: { kind: unknown; item: unknown }) => `${String(kind)}/${String(item)}`;

/** What of it changes something and fits, with the sums afterwards; what doesn't fit is `left`. */
function plan(wanted: readonly Wanted[], there: ReadonlyMap<string, There>, sums: Row) {
  const counts = JSON.parse(String(sums.counts)) as Partial<Record<Kind, number>>, left: LeftOut[] = [], changes: Wanted[] = [];
  let size = Number(sums.size), marks = Number(sums.marks);
  // First what is deleted, which makes room. A deleted thing leaves a mark.
  for (const one of wanted) {
    const old = there.get(idOf(one));
    if (one.text !== null || !old?.live) continue;
    changes.push(one);
    size -= old.size;
    counts[one.kind]!--;
    marks++;
  }
  for (const one of wanted) {
    if (one.text === null) continue;
    const { kind, item, text } = one, old = there.get(idOf(one)) ?? { size: 0, live: false, same: false }, count = counts[kind] ?? 0, longer = text.length - old.size;
    // Written again, it would only use up what may be written in a day.
    if (old.same) continue;
    const error = tooMany(kind, count, old.live) ?? tooLong(size, longer);
    if (error) {
      left.push({ kind, item, error });
      continue;
    }
    changes.push(one);
    size += longer;
    if (old.live) continue;
    counts[kind] = count + 1;
    // Kept again, it takes its mark away.
    if (there.has(idOf(one))) marks--;
  }
  return { changes, left, size, counts, marks };
}
const tooMany = (kind: Kind, count: number, live: boolean) => (!live && count >= most(kind) ? `No more than ${most(kind)} of a kind can be kept. Delete some first.` : null);
const tooLong = (size: number, longer: number) => (longer > 0 && size + longer > LIMITS.all ? "There is no more room. Delete something first." : null);

/** Keeps the items in place of what they were, and deletes those whose value is null. What there's no room for is `left`. */
export async function change(db: Database, person: string, items: readonly Given[], now = Date.now()): Promise<{ left: LeftOut[] }> {
  if (items.length > AT_ONCE) throw new Refused(400, `No more than ${AT_ONCE} at once`);
  // Of one that comes twice, the later counts.
  const wanted = [...new Map(items.map(wantedOf).map((w) => [idOf(w), w])).values()], asked = JSON.stringify(wanted.map(({ kind, item, text }) => [kind, item, text]));
  for (let attempt = 0; attempt < 3; attempt++) {
    const [sums, found] = await db.batch<Row>([db.prepare(SUMS_NOW).bind(person), db.prepare(THERE).bind(person, asked)]);
    const before = sums!.results[0];
    if (!before) throw NOBODY();
    const there = new Map(found!.results.map((r) => [idOf(r as { kind: unknown; item: unknown }), { size: Number(r.size), live: !!r.live, same: !!r.same }]));
    const { changes, left, size, counts, marks } = plan(wanted, there, before);
    if (!changes.length) return { left };
    const stamp = crypto.randomUUID();
    const [done] = await db.batch<Row>([
      // Not if another change came between: then it's worked out again.
      db.prepare(SUMS).bind(person, now, size, JSON.stringify(counts), marks, stamp, before.changed!),
      db.prepare(`${WRITE_ALL} ON CONFLICT (person, kind, item) DO UPDATE SET changed = excluded.changed, size = excluded.size, value = excluded.value`)
        .bind(person, stamp, JSON.stringify(changes.map(({ kind, item, text }) => [kind, item, text, text?.length ?? 0]))),
    ]);
    if (!done!.results.length) continue;
    if (marks > LIMITS.marks) await forgetMarks(db, person);
    return { left };
  }
  throw new Refused(409, STALE);
}
