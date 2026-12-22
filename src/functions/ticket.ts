// The ticket that opens files: a signed line saying whose it is and until when, so that a file can be
// given out without asking the database. Made and checked by jose.
import { jwtVerify, SignJWT } from "jose";

/** Its length in seconds. Who signs out elsewhere can still open files for so long. */
export const TICKET_SECONDS = 600;
const USE = "files";
const ALGORITHM = "HS256";

export interface Tickets {
  make(person: string, now?: Date): Promise<string>;
  /** Whose it is; null if it has ended or isn't one of ours. */
  read(ticket: string, now?: Date): Promise<string | null>;
}

/** Its key comes from Google's secret, so there is no other one to set and to keep. */
async function keyFrom(secret: string) {
  const text = (s: string) => new TextEncoder().encode(s);
  const whole = await crypto.subtle.importKey("raw", text(secret), "HKDF", false, ["deriveKey"]);
  return crypto.subtle.deriveKey({ name: "HKDF", hash: "SHA-256", salt: new Uint8Array(), info: text("stock-desk ticket") }, whole, { name: "HMAC", hash: "SHA-256", length: 256 }, false, ["sign", "verify"]);
}

export function makeTickets(secret: string): Tickets {
  let kept: CryptoKey | undefined;
  // Kept once it's there, not while it's being made: the host lets no call wait for another one's work.
  const key = async () => (kept ??= await keyFrom(secret));
  return {
    async make(person, now = new Date()) {
      const start = Math.floor(now.getTime() / 1000);
      return new SignJWT().setProtectedHeader({ alg: ALGORITHM }).setSubject(person).setAudience(USE).setExpirationTime(start + TICKET_SECONDS).sign(await key());
    },
    async read(ticket, now = new Date()) {
      if (!ticket) return null;
      try {
        const { payload } = await jwtVerify(ticket, await key(), { algorithms: [ALGORITHM], audience: USE, currentDate: now, requiredClaims: ["sub", "exp"] });
        return payload.sub || null;
      } catch {
        return null;
      }
    },
  };
}
