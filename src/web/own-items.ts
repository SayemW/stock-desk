// What a person keeps, as single items for the server. The page keeps some things in one piece, such
// as all flags; taken apart, two devices that each change another flag both keep theirs.

/** A kind and an item's name, as "flag/AAPL". */
export type ItemId = `${string}/${string}`;
export type Items = Map<ItemId, unknown>;

/** One key of the browser's storage, and how its text is made of items. */
interface Shelf {
  apart(raw: string): [item: string, value: unknown][];
  together(items: [item: string, value: unknown][]): string;
  kind: string;
}

const listOf = (kind: string, name: (one: Record<string, unknown>) => unknown): Shelf => ({
  kind,
  apart: (raw) => (JSON.parse(raw) as Record<string, unknown>[]).map((one) => [String(name(one)), one]),
  together: (items) => JSON.stringify(items.map(([, value]) => value)),
});

/** The text as it is, under the key's own name. */
const whole = (kind: string, key: string): Shelf => ({ kind, apart: (raw) => [[key, raw]], together: ([one]) => String(one![1]) });
const each = (kind: string, keys: string[]) => Object.fromEntries(keys.map((key) => [key, whole(kind, key)]));

const SHELVES: Record<string, Shelf> = {
  "stock-flags": {
    kind: "flag",
    apart: (raw) => Object.entries(JSON.parse(raw) as Record<string, unknown>),
    together: (items) => JSON.stringify(Object.fromEntries(items)),
  },
  // An alert has no name of its own; the same one made on two devices is one.
  "stock-desk:alerts": listOf("alert", (a) => [a.symbol, a.kind, a.above ? "above" : "below", a.target ?? ""].join(" ").trim()),
  "stock-desk:screens": listOf("screen", (s) => s.id),
  "stock-layouts": listOf("layout", (l) => l.name),
  "chart-layouts": listOf("arrangement", (l) => l.name),
  "stock-desk:screens:stars": {
    kind: "star",
    apart: (raw) => (JSON.parse(raw) as string[]).map((id) => [id, true]),
    together: (items) => JSON.stringify(items.map(([id]) => id)),
  },
  ...each("setting", ["stock-columns", "indicators", "chart-lines", "chart-extras", "chart-type", "chart-colours", "checklist", "news-marks"]),
  ...each("part", ["parts", "bar-width", "volume-share", "strip-heights"]),
};

/** Kinds with a key for each stock. */
const BY_STOCK = { note: "stock-desk:notes:", lines: "stock-desk:drawings:" };

function shelfOf(key: string): Shelf | null {
  if (Object.hasOwn(SHELVES, key)) return SHELVES[key]!;
  const found = Object.entries(BY_STOCK).find(([, start]) => key.startsWith(start) && key.length > start.length);
  return found ? whole(found[0], key.slice(found[1].length)) : null;
}

/** What kind of thing is kept under the key; null for what is only this browser's. */
export const kindOf = (key: string) => shelfOf(key)?.kind ?? null;

/** Whether what's under the key belongs to a person, and not only to this browser. */
export const isOwn = (key: string) => shelfOf(key) !== null;

/** Sizes and parts put away: they go along at a browser's first sign-in, and then stay with each browser. */
export const staysHere = (id: ItemId) => id.startsWith("part/");

/** The items in a text; none if it can't be read, and then nothing of it is sent or written over. */
export function apart(key: string, raw: string | null): Items | null {
  const shelf = shelfOf(key);
  if (!shelf || raw === null) return new Map();
  try { return new Map(shelf.apart(raw).map(([item, value]) => [`${shelf.kind}/${item}`, value])); }
  catch { return null; }
}

/** The text for the storage, or null where nothing is left to keep. */
export function together(key: string, items: Items): string | null {
  const shelf = shelfOf(key);
  if (!shelf || !items.size) return null;
  return shelf.together([...items].map(([id, value]) => [id.slice(id.indexOf("/") + 1), value]));
}

/** The storage's key an item belongs under; null for a kind this page doesn't know. */
export function keyOf(id: ItemId): string | null {
  const at = id.indexOf("/"), kind = id.slice(0, at), item = id.slice(at + 1);
  if (!item) return null;
  if (Object.hasOwn(BY_STOCK, kind)) return BY_STOCK[kind as keyof typeof BY_STOCK] + item;
  if (Object.hasOwn(SHELVES, item) && SHELVES[item]!.kind === kind) return item;
  if (kind === "setting" || kind === "part") return null;
  return Object.keys(SHELVES).find((key) => SHELVES[key]!.kind === kind) ?? null;
}

const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);

/** What is new, other or gone in `after`. */
export function changed(before: Items, after: Items): ItemId[] {
  const ids = new Set([...before.keys(), ...after.keys()]);
  return [...ids].filter((id) => before.has(id) !== after.has(id) || !same(before.get(id), after.get(id)));
}

/**
 * What was made in this browser before signing in, and what the account has already. Of most things
 * the account's stays; a note or drawn lines are work, so both are kept.
 */
export function joined(id: ItemId, theirs: unknown, here: unknown): unknown {
  if (theirs === undefined || theirs === null) return here;
  if (typeof theirs !== "string" || typeof here !== "string" || same(theirs, here)) return theirs;
  if (id.startsWith("note/")) return theirs.includes(here) ? theirs : `${theirs}\n\n${here}`;
  if (!id.startsWith("lines/")) return theirs;
  try {
    const all = [...(JSON.parse(theirs) as unknown[]), ...(JSON.parse(here) as unknown[])].map((one) => JSON.stringify(one));
    return `[${[...new Set(all)].join(",")}]`;
  } catch {
    return theirs;
  }
}
