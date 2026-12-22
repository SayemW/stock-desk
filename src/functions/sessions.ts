// People and their sessions in the host's database. Behind one small interface, so that a library
// could take its place. None does today: Better Auth takes several times the host's 10 ms a call.
import type { Database, Statement } from "./d1.ts";

export interface Person {
  /** Our own number as text, never given twice. */
  id: string;
  name: string;
}

export interface Sessions {
  /** Begins a session in place of `old`, and gives what the browser is to keep. */
  begin(who: { google: string; name: string }, old: string): Promise<{ token: string; person: Person }>;
  /** Whose session it is; null if there is none, it has ended, or it began when others were invited. */
  find(token: string): Promise<Person | null>;
  end(token: string): Promise<void>;
  /** Removes a person with all they kept, and signs them out everywhere. */
  forget(person: string): Promise<void>;
}

/** What removes a person's things from other tables. */
export type Forgetting = (db: Database, person: string) => Statement[];

/** A session's length in days, whether it is used or not. */
export const SESSION_DAYS = 60;
const DAY = 86_400_000;

const base64url = (bytes: Uint8Array) => btoa(String.fromCharCode(...bytes)).replaceAll("+", "-").replaceAll("/", "_").replace(/=+$/, "");
const hashOf = async (token: string) => base64url(new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(token))));

/** `rule` stands for who may come in: sessions that began under another one don't count. */
export function sessionsIn(db: Database, rule: string, forgetting: readonly Forgetting[], now = Date.now): Sessions {
  return {
    async begin({ google, name }, old) {
      const token = base64url(crypto.getRandomValues(new Uint8Array(32)));
      const me = "(SELECT CAST(id AS TEXT) FROM people WHERE google = ?)";
      const [came] = await db.batch<Person>([
        db.prepare("INSERT INTO people (google, name) VALUES (?, ?) ON CONFLICT (google) DO UPDATE SET name = excluded.name RETURNING CAST(id AS TEXT) id, name").bind(google, name),
        db.prepare(`DELETE FROM sessions WHERE person = ${me} AND (ends <= ? OR rule <> ?)`).bind(google, now(), rule),
        db.prepare("DELETE FROM sessions WHERE hash = ?").bind(await hashOf(old)),
        db.prepare(`INSERT INTO sessions (hash, person, rule, ends) VALUES (?, ${me}, ?, ?)`).bind(await hashOf(token), google, rule, now() + SESSION_DAYS * DAY),
      ]);
      return { token, person: came!.results[0]! };
    },
    async find(token) {
      if (!token) return null;
      return db.prepare("SELECT s.person id, p.name FROM sessions s JOIN people p ON p.id = CAST(s.person AS INTEGER) WHERE s.hash = ? AND s.rule = ? AND s.ends > ?")
        .bind(await hashOf(token), rule, now()).first<Person>();
    },
    async end(token) {
      await db.prepare("DELETE FROM sessions WHERE hash = ?").bind(await hashOf(token)).run();
    },
    async forget(person) {
      await db.batch([
        ...forgetting.flatMap((statements) => statements(db, person)),
        db.prepare("DELETE FROM sessions WHERE person = ?").bind(person),
        db.prepare("DELETE FROM people WHERE id = CAST(? AS INTEGER)").bind(person),
      ]);
    },
  };
}
