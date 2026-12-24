// The ready-made files at our address (docs/ready-made.md), and the page's answers from them. Where the
// server gives out none, every question goes to the server itself.
import { FORM, formOf, HOME } from "../shared/ready.ts";
import { pastOf, type PastFile } from "../shared/ready-past.ts";
import { readFiles } from "../shared/several.ts";
import { SYMBOL } from "../shared/symbols.ts";
import { answered, patiently, reach } from "./answer.ts";
import { makeDesk } from "./desk.ts";
import type { GetFile } from "./night.ts";
import { Refused } from "./own.ts";
import { NotKept } from "./past-night.ts";
import { untilMoved } from "./past.ts";
import { mustBeginAnew } from "./build.ts";
import { NIGHT, STORE } from "./place.ts";

/** A new night comes once a day, and each look is one of the calls that a day has for everybody. */
const LOOK = 30 * 60_000;
/** Sooner where the files of the night are gone and no other is there yet. */
const LOOK_SOON = 60_000;
/** While the evening's night may come any minute. The page repeats its question every five, so a little less. */
const LOOK_OFTEN = 4 * 60_000;
let isNear = () => false;
/** Says whether that is so. It's asked each time anew, so that nobody has to say when it's over. */
export const lookOftenWhile = (near: () => boolean) => { isNear = near; };
/** On one's own computer a look costs nothing, and the server there says how far the data is. */
const atHome = (night: string | null | undefined) => night === null || !!night?.startsWith(HOME);

export interface Place {
  /** The name of the newest night; null where there are no files. */
  current(): Promise<string | null>;
  file(night: string, name: string): Promise<unknown>;
  /** What there was on a past day, which isn't of any night. */
  past(day: string): Promise<PastFile>;
  /** The night that this browser has files of since the last visit. */
  held(): string | null;
  /** From now on this is the one: the files of any other can go. Null where there are none any more. */
  hold(night: string | null): void;
  /** The newest night has another form than this page can read. */
  misfit(): void;
}

/** The night is over, and another is there. */
class Over extends Error {}

/** The files of one night. Where its first part is asked for a second time, it has turned out to be over. */
function ofNight(night: string, place: Place, again: () => Promise<void>): GetFile {
  let begun = false;
  return async (file) => {
    if (file === "first" && begun) await again();
    if (file !== "first") return place.file(night, file);
    begun = true;
    return place.file(night, file).catch(async (error: unknown) => {
      // It's gone, and the browser hasn't kept it either.
      if (error instanceof Refused && error.status === 404) await again();
      throw error;
    });
  };
}

type Desk = ReturnType<typeof makeDesk>;

const fits = (night: string) => formOf(night) === FORM;

interface Question { path: string; payload: unknown; day: string | null }

/** The answer from the files of the night that is there when it's done. */
async function answerOf<T>(desk: () => Desk | null, { path, payload, day }: Question): Promise<{ answer: T } | null> {
  for (;;) {
    const asked = desk(), found = asked?.(path, payload, day);
    if (!found) return null;
    try {
      const value = await found;
      // The file is there, but not what is asked for.
      return value === undefined ? null : { answer: value as T };
    } catch (error) {
      if (error instanceof NotKept) return null;
      if (!(error instanceof Over) || asked === desk()) throw error;
    }
  }
}

/** `changed` is called when all answers are of a newer night than before. */
export function makeFiles(place: Place, changed: () => void, now = Date.now) {
  /** Null where there are no files at all; unset until that is known. */
  let night: string | null | undefined = place.held() ?? undefined;
  // Left there by the page of another build.
  if (night && !fits(night)) night = undefined;
  let desk: Desk | null = null;
  let looking: Promise<void> | null = null, looked = -Infinity;

  const deskOf = (name: string) => makeDesk(ofNight(name, place, async () => {
    // One that was only being made ready isn't whole, and the page stays with what it has.
    if (night !== name) throw new Over();
    looked = -Infinity;
    await look();
    if (night !== name) throw new Over();
    looked = now() - LOOK + LOOK_SOON;
  }), { get: (day) => place.past(day), near: atHome(name) });

  async function take(name: string | null) {
    if (name === night) return;
    if (name !== null && !fits(name)) {
      // The page stays with what it has until its newer build is there.
      night ??= null;
      return place.misfit();
    }
    const next = name === null ? null : deskOf(name), before = night;
    // What the page shows is all there before it goes over, so that nothing is empty in between.
    if (before) await next?.("scores")?.then(() => next("values", { symbols: [], ids: [] }));
    night = name;
    desk = next;
    place.hold(name);
    if (before) changed();
  }

  /** Asks for the newest night, once at a time, and online no more often than every half hour, but while a new one is near. */
  function look(): Promise<void> {
    if (looking) return looking;
    if (!atHome(night) && now() - looked < (isNear() ? LOOK_OFTEN : LOOK)) return Promise.resolve();
    looked = now();
    const asked = place.current().then(take);
    // Without an answer, the next question asks again where nothing is known yet.
    looking = asked.finally(() => { looking = null; });
    looking.catch(() => { if (night === undefined) looked = -Infinity; });
    return looking;
  }

  if (night) desk = deskOf(night);

  /** The answer, or null where the server is to be asked. `seen` says whether someone is looking at the page. */
  return async function fromFiles<T>(path: string, payload?: unknown, { seen = true, day = null }: { seen?: boolean; day?: string | null } = {}): Promise<{ answer: T } | null> {
    if (night === undefined) await look();
    // The night of the last visit answers at once. Whether there's a newer one is asked meanwhile, and again
    // with the question how far everything is, which the page repeats every few minutes.
    else if (seen && (looked === -Infinity || path === "status")) look().catch(() => {});
    if (path === "status" && atHome(night)) return null;
    return answerOf<T>(() => desk, { path, payload, day });
  };
}

const addressOf = (night: string, name: string) => `/n/${night}/${name.split("/").map(encodeURIComponent).join("/")}`;
/** None in a private window of some browsers, or at an address without encryption: then each visit fetches what it needs. */
const store = () => (typeof caches === "undefined" ? Promise.resolve(null) : caches.open(STORE).catch(() => null));

/** Nights that were here and are over. */
const gone = new Set<string>();

async function clearBut(night: string | null) {
  const files = await store();
  for (const { url } of await files?.keys() ?? []) if (night === null || !new URL(url).pathname.startsWith(`/n/${night}/`)) await files!.delete(url);
}

/** The host gives a person only so many past days a day, so one that was fetched is kept as long as the night. */
async function pastFile(day: string): Promise<PastFile> {
  const signal = untilMoved(), address = addressOf("past", day), files = await store(), held = await files?.match(address, { ignoreVary: true });
  if (held) return pastOf(held);
  const response = await patiently(() => reach(address, { signal, ...(files && { cache: "no-store" as const }) }));
  if (!response.ok) return answered<never>(response);
  files?.put(address, response.clone()).then(() => localStorage.getItem(NIGHT) === null && files.delete(address)).catch(() => {});
  return pastOf(response);
}

/** Files that a small request will bring any moment: opened meanwhile, such a stock isn't asked for a second time. */
const onTheWay = new Map<string, Promise<unknown>>();
const SMALL = 3;

/** What the host knows of the evening under way: whose data, and when it can be expected, in ms. */
export interface Expected { session: string; ratings: number | null; figures: number | null }
let expected: Expected | null = null;
export const expectedNow = () => expected;

/** "2026-12-24 1798142000000 -": the session, its ratings and its figures. A dash is for what is there, or what nobody knows. */
export function expectedOf(said: string | null): Expected | null {
  const [, session, ratings, figures] = /^(\d{4}-\d\d-\d\d) (\d{13}|-) (\d{13}|-)$/.exec(said ?? "") ?? [], at = (text: string) => (text === "-" ? null : Number(text));
  return session ? { session, ratings: at(ratings!), figures: at(figures!) } : null;
}

/** The host names a time no longer once it has passed. It still says until when the evening was thought to take. */
export const passed = (known: Expected | null, now: number) => (known?.ratings && known.ratings <= now ? known : null);

const place: Place = {
  misfit: mustBeginAnew,
  past: pastFile,
  async current() {
    const response = await fetch("/n/current", { cache: "no-store" });
    expected = expectedOf(response.headers.get("x-expected")) ?? passed(expected, Date.now());
    if (expected) document.dispatchEvent(new Event("expected"));
    if (response.status === 404) return null;
    return response.ok ? (await response.text()).trim() : answered<never>(response);
  },
  async file(night, name) {
    const address = addressOf(night, name);
    await onTheWay.get(address);
    const files = await store(), held = await files?.match(address, { ignoreVary: true });
    if (held) return held.json();
    // In one store only, and that is the one which can be cleared.
    const response = await reach(address, files ? { cache: "no-store" } : {});
    if (response.ok) {
      // One that was still on its way when its night ended isn't kept either.
      files?.put(address, response.clone()).then(() => gone.has(night) && files.delete(address)).catch(() => {});
    }
    return answered(response);
  },
  held: () => localStorage.getItem(NIGHT),
  hold(night) {
    const before = localStorage.getItem(NIGHT);
    if (before !== null) gone.add(before);
    if (night === null) localStorage.removeItem(NIGHT);
    else {
      gone.delete(night);
      localStorage.setItem(NIGHT, night);
    }
    void clearBut(night).catch(() => {});
  },
};

let files: ReturnType<typeof makeFiles> | null = null;
/** `day` is the past day that is asked about, or null for the latest. */
export const fromFiles = <T>(path: string, payload?: unknown, day: string | null = null) => {
  files ??= makeFiles(place, () => document.dispatchEvent(new Event("new-night")));
  return files<T>(path, payload, { seen: path !== "status" || !document.hidden, day });
};

/**
 * Puts these stocks' files into the browser's store with one request, so that they're there when they're
 * opened. Nothing is done where there are no files, or no store to put them into.
 */
export async function fetchAhead(symbols: readonly string[]) {
  const night = localStorage.getItem(NIGHT), files = night === null ? null : await store();
  if (!files) return;
  const address = (symbol: string) => addressOf(night!, `stock/${symbol}`);
  const held = await Promise.all(symbols.map((symbol) => files.match(address(symbol), { ignoreVary: true })));
  const missing = symbols.filter((symbol, i) => !held[i] && SYMBOL.test(symbol));
  if (!missing.length) return;
  const coming = fetchThese(night!, missing, files);
  if (missing.length > SMALL) return coming;
  const done = coming.catch(() => {});
  for (const symbol of missing) onTheWay.set(address(symbol), done);
  await coming.finally(() => { for (const symbol of missing) onTheWay.delete(address(symbol)); });
}

async function fetchThese(night: string, missing: readonly string[], files: Cache) {
  const response = await fetch(addressOf(night, `stocks/${missing.join(",")}`), { cache: "no-store", priority: "low" });
  if (!response.ok) throw new Error(`No stocks ahead: ${response.status}`);
  const found = await readFiles(new Uint8Array(await response.arrayBuffer()));
  // Another night has come meanwhile, or nobody is signed in any more: nothing of this one may be left over.
  if (localStorage.getItem(NIGHT) !== night) return;
  await Promise.all([...found].map(([symbol, text]) => text === null ? null : files.put(addressOf(night, `stock/${symbol}`), new Response(text, { headers: { "content-type": "application/json" } }))));
  if (gone.has(night)) await Promise.all(missing.map((symbol) => files.delete(addressOf(night, `stock/${symbol}`))));
}

/** Whether the files come from this computer, where fetching many costs nobody anything. */
export const areNear = () => atHome(localStorage.getItem(NIGHT));
