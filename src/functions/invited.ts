// Whom the owner has let in beside the address in `INVITED`: a list in the database, so that inviting
// somebody signs nobody out. It holds no e-mail address, only what a key of its own makes of one.
import { createHmac } from "node:crypto";
import { rows, type Database } from "./d1.ts";
import { Refused } from "./refused.ts";
import { ruleBy } from "./sessions.ts";
import type { Online } from "../server/online.ts";

export const MOST_INVITED = 20;
const LONGEST_NAME = 40;

export interface Invited {
  hash: string;
  name: string;
  /** In ms. */
  added: number;
  /** False once Google's secret has changed: the address then has to be typed in again. */
  works: boolean;
}

/** As it's compared: Google has it in letters of ASCII, and capitals make no other account. Null for what is no address. */
function addressFrom(text: string): string | null {
  const address = text.trim();
  return address.length <= 254 && /^[!-+\--?A-~]+@[A-Za-z0-9.-]+\.[A-Za-z0-9-]+$/.test(address) ? address.toLowerCase() : null;
}

/** `rule` is what sessions of the address in the settings begin under. */
export function invitedIn(db: Database, { secret, invited: fixed }: Pick<Online, "secret" | "invited">, rule: string, now = Date.now) {
  const keyed = (key: string | Buffer, text: string) => createHmac("sha256", key).update(text);
  // From Google's secret as the ticket's, and for this use alone.
  const own = keyed(secret, "stock-desk invited").digest(), key = keyed(own, "").digest("base64url").slice(0, 16);
  const hashOf = (address: string) => keyed(own, address).digest("base64url");

  return {
    /** The entry that lets this address in; null if there is none. */
    async entryOf(text: string): Promise<string | null> {
      const address = addressFrom(text), hash = address && hashOf(address);
      return hash && (await rows(db, "SELECT hash FROM invited WHERE hash = ?", hash)).length ? hash : null;
    },
    async all(): Promise<Invited[]> {
      return (await rows(db, "SELECT hash, key, name, added FROM invited ORDER BY added, hash"))
        .map((r) => ({ hash: String(r.hash), name: String(r.name), added: Number(r.added), works: r.key === key }));
    },
    /** The same address once more only gets the new name. */
    async add(text: string, called: string): Promise<void> {
      const address = addressFrom(text), name = called.trim();
      if (!address) throw new Refused(400, "That isn't an e-mail address.");
      if (!name || name.length > LONGEST_NAME || name.includes("@")) throw new Refused(400, `Type a name of up to ${LONGEST_NAME} letters, without an @: the address itself isn't kept.`);
      if (fixed.has(address)) throw new Refused(400, "That address is in the app's settings, so it's invited already.");
      const hash = hashOf(address);
      const { meta } = await db.prepare(`INSERT INTO invited (hash, key, name, added) SELECT ?, ?, ?, ? WHERE (SELECT count(*) FROM invited WHERE hash <> ?) < ?
        ON CONFLICT (hash) DO UPDATE SET name = excluded.name`).bind(hash, key, name, now(), hash, MOST_INVITED).run();
      if (!meta.changes) throw new Refused(400, `The list is full: ${MOST_INVITED} people at most. Remove somebody first.`);
    },
    /** Ends their sessions and messages with it, and nobody else's. What they kept stays. */
    async remove(hash: string): Promise<void> {
      const theirs = ruleBy(rule, hash), ofThem = "session IN (SELECT hash FROM sessions WHERE rule = ?)";
      await db.batch([
        db.prepare(`DELETE FROM push_waiting WHERE ${ofThem}`).bind(theirs), db.prepare(`DELETE FROM push_devices WHERE ${ofThem}`).bind(theirs),
        db.prepare("DELETE FROM sessions WHERE rule = ?").bind(theirs), db.prepare("DELETE FROM invited WHERE hash = ?").bind(hash),
      ]);
    },
  };
}
export type InvitedList = ReturnType<typeof invitedIn>;
