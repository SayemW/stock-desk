// People and their sessions in the host's database. Behind one small interface, so that a library
// could take its place. None does today: Better Auth takes several times the host's 10 ms a call.
import { rows, type Database, type Statement } from "./d1.ts";

export interface Person {
  /** Our own, made up at random. */
  id: string;
  name: string;
  /** Whether the app is theirs. */
  isOwner: boolean;
  /** When they were last here, in ms; 0 for never. */
  seen: number;
}

export interface Sessions {
  /** Begins a session in place of `old`, and gives what the browser is to keep. */
  begin(who: { google: string; name: string }, old: string): Promise<string>;
  /** Whose session it is; null if there is none, it has ended, or it began when others were invited. */
  find(token: string): Promise<Person | null>;
  end(token: string): Promise<void>;
  /** Removes a person with all they kept, and signs them out everywhere. */
  forget(person: string): Promise<void>;
}

/** What another part adds for a person, in the same batch: when the account is made, at each sign-in, or when it is deleted. */
export type Part = (db: Database, person: string) => Statement[];
export interface Parts { starting?: readonly Part[]; arriving?: readonly Part[]; forgetting?: readonly Part[] }

/** A session's length in days, whether it is used or not. */
export const SESSION_DAYS = 60;
const DAY = 86_400_000;

const base64url = (bytes: Uint8Array) => btoa(String.fromCharCode(...bytes)).replaceAll("+", "-").replaceAll("/", "_").replace(/=+$/, "");
export const hashOf = async (token: string) => base64url(new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(token))));

/** `rule` stands for who may come in: sessions that began under another one don't count. */
export function sessionsIn(db: Database, rule: string, { starting = [], arriving = [], forgetting = [] }: Parts = {}, now = Date.now): Sessions {
  const known = async (google: string) => (await rows(db, "SELECT id FROM people WHERE google = ?", google))[0]?.id;

  /** The id of who came; someone new gets one. */
  async function idOf(google: string, name: string): Promise<string> {
    const found = await known(google);
    if (found) return String(found);
    const id = crypto.randomUUID();
    try {
      await db.batch([db.prepare("INSERT INTO people (id, google, name) VALUES (?, ?, ?)").bind(id, google, name), ...starting.flatMap((part) => part(db, id))]);
      return id;
    } catch (error) {
      // Another browser of theirs may have been first.
      const other = await known(google);
      if (!other) throw error;
      return String(other);
    }
  }

  return {
    async begin({ google, name }, old) {
      const token = base64url(crypto.getRandomValues(new Uint8Array(32))), id = await idOf(google, name);
      await db.batch([
        db.prepare("UPDATE people SET name = ? WHERE id = ? AND name <> ?").bind(name, id, name),
        db.prepare("DELETE FROM sessions WHERE person = ? AND (ends <= ? OR rule <> ?)").bind(id, now(), rule),
        db.prepare("DELETE FROM sessions WHERE hash = ?").bind(await hashOf(old)),
        // Not for an account that was deleted just now.
        db.prepare("INSERT INTO sessions (hash, person, rule, ends) SELECT ?, id, ?, ? FROM people WHERE id = ?").bind(await hashOf(token), rule, now() + SESSION_DAYS * DAY, id),
        ...arriving.flatMap((part) => part(db, id)),
      ]);
      return token;
    },
    async find(token) {
      if (!token) return null;
      const [found] = await rows(db, `SELECT p.id, p.name, o.id IS NOT NULL is_owner, coalesce(v.last, 0) seen FROM sessions s JOIN people p ON p.id = s.person
        LEFT JOIN owner o ON o.id = 1 AND o.person = p.id LEFT JOIN seen v ON v.person = p.id WHERE s.hash = ? AND s.rule = ? AND s.ends > ?`, await hashOf(token), rule, now());
      return found ? { id: String(found.id), name: String(found.name), isOwner: Boolean(found.is_owner), seen: Number(found.seen) } : null;
    },
    async end(token) {
      await rows(db, "DELETE FROM sessions WHERE hash = ?", await hashOf(token));
    },
    async forget(person) {
      await db.batch([
        ...forgetting.flatMap((part) => part(db, person)),
        db.prepare("DELETE FROM sessions WHERE person = ?").bind(person),
        db.prepare("DELETE FROM people WHERE id = ?").bind(person),
      ]);
    },
  };
}
