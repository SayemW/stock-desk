// The one place through which the page keeps things. Without sign-in it is the browser's storage and
// nothing else. For someone signed in, the browser holds a copy under the person's number, so that the
// page is there at once, and every change also goes to the server, whose copy counts.
import { easternTime } from "../shared/eastern.ts";
import { apart, changed, isOwn, joined, keyOf, staysHere, together, type ItemId, type Items } from "./own-items.ts";

export interface ServerItem { kind: string; item: string; value: unknown; changed?: number }
/** `unchecked` only where the server checks the alerts by itself: since when it hasn't, in ms, or null while all is well. */
export interface Answer { now: number; whole: boolean; items: ServerItem[]; unchecked?: number | null }

/** The files don't have it for a past day. One's own computer may still work it out. */
export class NotKept extends Error {}

/** An answer that isn't the one asked for, with its HTTP status. */
export class Refused extends Error {
  status: number;
  /** There is nothing more to be had today, however often one asks. */
  forToday = false;
  /** Neither the stocks nor the funds have this symbol, and both lists are there: it's new, or has changed. */
  isUnlisted = false;
  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

/** The host answers nobody any more today. It begins again at midnight UTC. */
export class UsedUp extends Refused {
  forToday = true;
  constructor() {
    super(429, `Today's free visits are used up for everybody. It goes on at ${easternTime(new Date().setUTCHours(24, 0, 0, 0))}.`);
  }
}

/** Why a request was turned away. Our own limits say when to come back; the host's doesn't. */
export function refusal(response: Response, why?: string): Refused {
  if (response.status !== 429) return new Refused(response.status, why ?? `The server answered ${response.status}`);
  const seconds = response.headers.get("retry-after");
  if (why === undefined && !seconds) return new UsedUp();
  // Of a minute's calls, a minute at the most; of a day's, until midnight.
  return Object.assign(new Refused(429, why ?? "That was a lot at once. Please wait a moment."), { forToday: Number(seconds) > 60 });
}

/** The server's side; the test has its own. */
export interface Server {
  since(time: number | null): Promise<Answer>;
  put(id: ItemId, value: unknown): Promise<unknown>;
  remove(id: ItemId): Promise<unknown>;
  /** Many changes in one request; null deletes. `left` are those there was no room for, and why. */
  many(items: ServerItem[]): Promise<{ left: { kind: string; item: string; error: string }[] }>;
  /** Takes only what the account never had. `left` is what it had no room for. */
  along(items: ServerItem[]): Promise<{ left?: ServerItem[] }>;
}

type Store = Pick<Storage, "getItem" | "setItem" | "removeItem" | "key" | "length">;
/** `key` is null where the browser's storage was cleared. */
type Watcher = (key: string | null, value: string | null) => void;

const PERSON = "own-person";
/** As much as goes into one request, with room below the server's 200,000 characters. */
const PART = 150_000;
/** The server takes 1,000 things at once. */
const THINGS = 500;

const itemOf = (id: ItemId, value: unknown): ServerItem => ({ kind: id.slice(0, id.indexOf("/")), item: id.slice(id.indexOf("/") + 1), value });

/** The items in parts that each fit into a request. One that is too big by itself goes alone, to be refused alone. */
export function inParts(items: ServerItem[], most = PART): ServerItem[][] {
  const parts: ServerItem[][] = [];
  let room = 0;
  for (const item of items) {
    const size = JSON.stringify(item).length + 1;
    if (!parts.length || size > room || parts.at(-1)!.length === THINGS) {
      parts.push([]);
      room = most;
    }
    parts.at(-1)!.push(item);
    room -= size;
  }
  return parts;
}

const keysOf = (store: Store) => Array.from({ length: store.length }, (_, i) => store.key(i)!);

export class Own {
  #store: Store;
  #watchers: Watcher[] = [];
  #person: string | null;
  /** Who checks the alerts: the page itself, or the server; undefined until that has answered. */
  checking: { page: true } | { page: false; unchecked: number | null } | undefined;
  /** Called after a change that has to be sent. */
  onChange = () => {};
  /** Called where something of a person's is kept while nobody is signed in. */
  onHere: (key: string) => void = () => {};

  constructor(store: Store) {
    this.#store = store;
    this.#person = store.getItem(PERSON);
    if (this.#person === null) this.checking = { page: true };
  }

  /** The number of the person whose copy this is; null for whoever is at this browser. */
  get person() {
    return this.#person;
  }

  #start = (person = this.#person) => `own:${person}:`;
  /** Where the browser really has it. */
  #place = (key: string) => (this.#person !== null && isOwn(key) ? this.#start() + key : key);

  getItem = (key: string) => this.#store.getItem(this.#place(key));

  /** Throws where the storage would. */
  setItem = (key: string, value: string) => this.#change(key, value);
  removeItem = (key: string) => this.#change(key, null);

  #write(place: string, value: string | null) {
    if (value === null) this.#store.removeItem(place);
    else this.#store.setItem(place, value);
  }

  #change(key: string, value: string | null) {
    const place = this.#place(key), before = this.#store.getItem(place);
    if (before === value) return;
    this.#write(place, value);
    if (place === key) {
      if (isOwn(key)) this.onHere(key);
      return;
    }
    const old = apart(key, before) ?? new Map(), next = apart(key, value);
    if (!next) return;
    const ids = changed(old, next).filter((id) => !staysHere(id));
    if (!ids.length) return;
    this.#add("unsent", ids);
    this.onChange();
  }

  /** The server's latest answer to a question, for when it can't be reached. Kept only for a person, with the rest of their copy; it's never sent. */
  noteAnswer(question: string, answer: unknown) {
    if (this.#person === null) return;
    // Without room for it the page works all the same.
    try { this.#store.setItem(`${this.#start()}answer:${question}`, JSON.stringify(answer)); } catch { /* as above */ }
  }

  lastAnswer<T>(question: string): T | null {
    return this.#person === null ? null : JSON.parse(this.#store.getItem(`${this.#start()}answer:${question}`) ?? "null") as T | null;
  }

  /** What the server doesn't have yet, also after a reload. */
  unsent = (person = this.#person) => this.#ids("unsent", person);
  /** What the account has no room for, or doesn't take: it stays in this browser. */
  left = (person = this.#person) => this.#ids("left", person);
  /** What would be lost with this browser's copy. */
  onlyHere = (person = this.#person) => [...new Set([...this.unsent(person), ...this.left(person)])];

  #ids(list: "unsent" | "left", person: string | null): ItemId[] {
    if (person === null) return [];
    try { return JSON.parse(this.#store.getItem(`${this.#start(person)}${list}`) ?? "[]") as ItemId[]; }
    catch { return []; }
  }

  #add(list: "unsent" | "left", ids: readonly ItemId[]) {
    if (ids.length) this.#store.setItem(`${this.#start()}${list}`, JSON.stringify([...new Set([...this.#ids(list, this.#person), ...ids])]));
  }

  #drop(list: "unsent" | "left", id: ItemId) {
    const held = this.#ids(list, this.#person);
    if (held.includes(id)) this.#store.setItem(`${this.#start()}${list}`, JSON.stringify(held.filter((other) => other !== id)));
  }

  #valueOf(id: ItemId): unknown {
    const key = keyOf(id);
    return key === null ? undefined : apart(key, this.getItem(key))?.get(id);
  }

  /** Called when something is kept that this page didn't write: by another tab, or on another device. */
  watch(watcher: Watcher) {
    this.#watchers.push(watcher);
  }

  /** The same for one key; the value is null too where the storage was cleared. */
  on = (key: string, heard: (value: string | null) => void) => this.watch((other, value) => { if (other === key || other === null) heard(value); });

  #tell = (key: string | null, value: string | null) => { for (const watcher of this.#watchers) watcher(key, value); };

  /** What the browser says when another tab has written or cleared the storage. */
  elsewhere(place: string | null, value: string | null) {
    const start = this.#start();
    if (place === null) return this.#tell(null, null);
    const mine = this.#person !== null && place.startsWith(start), key = mine ? place.slice(start.length) : place;
    // Of what belongs to a person, only this one's copy counts, and what is only for this file is nobody's news.
    if (isOwn(key) ? mine === (this.#person !== null) : !key.startsWith("own") && !mine) this.#tell(key, value);
  }

  /** Sends every change that the server doesn't have. Returns why one can't be kept, if so. Throws where it can't be reached. */
  async send(server: Server): Promise<string | null> {
    const person = this.#person;
    let problem: string | null = null;
    // Alerts go one at a time, as the server has more to do for each.
    const many = this.unsent().filter((id) => !id.startsWith("alert/")).map((id) => itemOf(id, this.#valueOf(id) ?? null));
    for (const part of many.length > 1 ? inParts(many) : []) {
      const refused = await this.#sendMany(server, part);
      if (this.#person !== person) return null;
      for (const { kind, item, value } of refused ? part : []) problem = this.#sent(`${kind}/${item}`, value ?? undefined, refused!.get(`${kind}/${item}`) ?? null) ?? problem;
    }
    for (const id of this.unsent()) {
      const value = this.#valueOf(id), refused = await this.#sendOne(server, id, value);
      if (this.#person !== person) return null;
      problem = this.#sent(id, value, refused) ?? problem;
    }
    return problem;
  }

  /** Notes that the server has it, or `refused` it, and why. */
  #sent(id: ItemId, value: unknown, refused: string | null): string | null {
    if (refused !== null) this.#add("left", [id]);
    else {
      this.#drop("left", id);
      // There may be room now.
      if (value === undefined) this.#add("unsent", this.left());
    }
    // Changed again meanwhile, it still has to go.
    if (JSON.stringify(this.#valueOf(id)) === JSON.stringify(value)) this.#drop("unsent", id);
    return refused;
  }

  /** Why some weren't taken; null where they have to go one at a time, as one of them is refused. */
  async #sendMany(server: Server, items: ServerItem[]): Promise<Map<string, string> | null> {
    try {
      const { left } = await server.many(items);
      return new Map(left.map(({ kind, item, error }) => [`${kind}/${item}`, error]));
    } catch (error) {
      if (error instanceof Refused && [400, 404, 405, 413].includes(error.status)) return null;
      throw error;
    }
  }

  /** Why the server doesn't take it, or null where it has. */
  async #sendOne(server: Server, id: ItemId, value: unknown): Promise<string | null> {
    try {
      await (value === undefined ? server.remove(id) : server.put(id, value));
      return null;
    } catch (error) {
      // Too big or not allowed will be so next time as well; anything else may pass.
      if (error instanceof Refused && [400, 413].includes(error.status)) return error.message;
      throw error;
    }
  }

  /** Takes what other devices have changed. What is still to be sent stays: it's the later change. */
  async fetch(server: Server) {
    const person = this.#person, at = `${this.#start()}since`;
    const since = Number(this.#store.getItem(at)) || null;
    const answer = await server.since(since);
    if (person === null || this.#person !== person) return;
    this.checking = answer.unchecked === undefined ? { page: true } : { page: false, unchecked: answer.unchecked };
    this.#take(answer, since === null);
    this.#store.setItem(at, String(answer.now));
  }

  #take({ items, whole }: Answer, first: boolean) {
    const unsent = new Set(this.onlyHere()), byKey = new Map<string, Items>();
    const all = whole || first;
    if (all) for (const key of this.#keys()) byKey.set(key, new Map());
    for (const { kind, item, value } of items) {
      const id: ItemId = `${kind}/${item}`, key = keyOf(id);
      if (key !== null) byKey.set(key, (byKey.get(key) ?? new Map()).set(id, value));
    }
    for (const [key, news] of byKey) this.#takeKey(key, news, unsent, all);
  }

  #takeKey(key: string, news: Items, unsent: Set<ItemId>, all: boolean) {
    const raw = this.getItem(key), held = apart(key, raw);
    // What can't be read isn't written over.
    if (!held) return;
    const gone = (id: ItemId) => all && !news.has(id) && !unsent.has(id) && !staysHere(id);
    const next: Items = new Map([...held].filter(([id]) => !gone(id)));
    for (const [id, value] of news) {
      if (unsent.has(id) || (staysHere(id) && (!all || held.has(id)))) continue;
      if (value === null) next.delete(id);
      else next.set(id, value);
    }
    if (!changed(held, next).length) return;
    const text = together(key, next);
    this.#write(this.#place(key), text);
    this.#tell(key, text);
  }

  /** The keys of what belongs to the person, or to nobody where there is none. */
  #keys(person = this.#person): string[] {
    const start = person === null ? "" : this.#start(person);
    return keysOf(this.#store).filter((place) => place.startsWith(start)).map((place) => place.slice(start.length)).filter(isOwn);
  }

  /**
   * Someone has signed in here. What was kept in this browser before goes along, and only once the
   * server has it is it taken away here, or the next person to sign in would take it along too.
   * Throws where the server can't be reached; then nothing has changed.
   */
  async signedIn(person: string, server: Server) {
    const here: Items = new Map(), read: string[] = [];
    for (const key of this.#keys(null)) {
      const items = apart(key, this.#store.getItem(key));
      if (!items) continue;
      read.push(key);
      for (const [id, value] of items) here.set(id, value);
    }
    const before = new Map(read.map((key) => [key, this.#store.getItem(key)]));
    const left = new Set<ItemId>();
    for (const part of inParts([...here].map(([id, value]) => itemOf(id, value)))) {
      for (const { kind, item } of (await server.along(part)).left ?? []) left.add(`${kind}/${item}`);
    }
    const answer = await server.since(null);
    this.#clearOthers(person);
    this.#person = person;
    const theirs: Items = new Map(answer.items.map(({ kind, item, value }) => [`${kind}/${item}` as ItemId, value]));
    this.#add("left", [...left]);
    this.#takeAlong(here, theirs, answer);
    this.#store.setItem(`${this.#start()}since`, String(answer.now));
    this.#store.setItem(PERSON, person);
    // Written meanwhile by another tab, it waits for the next time.
    for (const [key, text] of before) if (this.#store.getItem(key) === text) this.#store.removeItem(key);
  }

  #takeAlong(here: Items, theirs: Items, answer: Answer) {
    const other: ItemId[] = [], byKey = new Map<string, Items>(), unsent = new Set(this.unsent()), left = new Set(this.left());
    for (const [id, value] of here) {
      // Where the session had only ended, this copy may be ahead of the server's.
      const account = unsent.has(id) ? this.#valueOf(id) : theirs.get(id);
      const kept = staysHere(id) ? value : joined(id, account, value);
      if (!staysHere(id) && !left.has(id) && JSON.stringify(kept) !== JSON.stringify(theirs.get(id))) other.push(id);
      const key = keyOf(id)!;
      byKey.set(key, (byKey.get(key) ?? new Map()).set(id, kept));
    }
    // First what differs from the server's, marked as still to be sent; then the rest of the server's around it.
    this.#add("unsent", other);
    for (const [key, items] of byKey) {
      const held = apart(key, this.getItem(key)) ?? new Map();
      this.#write(this.#place(key), together(key, new Map([...held, ...items])));
    }
    this.#take(answer, true);
  }

  #clear(person: string) {
    const start = this.#start(person);
    for (const place of keysOf(this.#store)) if (place.startsWith(start)) this.#store.removeItem(place);
  }

  /** Copies of people whose sessions ended here, unless something in them still has to be sent. */
  #clearOthers(person: string) {
    const others = new Set(keysOf(this.#store).flatMap((place) => /^own:([^:]+):/.exec(place)?.[1] ?? []));
    others.delete(person);
    for (const other of others) if (!this.onlyHere(other).length) this.#clear(other);
  }

  /** The session has ended. The copy stays for when the same person signs in again, but isn't shown any more. */
  ended() {
    this.#store.removeItem(PERSON);
    this.#person = null;
  }

  /** Signed out, or the account is deleted: the person's copy leaves this browser. */
  signedOut() {
    if (this.#person === null) return;
    this.#clear(this.#person);
    this.#store.removeItem(PERSON);
    this.#person = null;
  }
}
