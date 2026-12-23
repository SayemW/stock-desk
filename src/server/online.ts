// The settings for running the app at a public address, where people sign in with Google. Without
// them it is the app on one's own computer.
import { createHmac } from "node:crypto";

export interface Online {
  /** Google's id for this app, and the secret that goes with it. */
  id: string;
  secret: string;
  /** The public address, without a path. */
  address: string;
  who: "invited" | "anyone";
  /** E-mail addresses in lower case. At the host, one alone also makes whoever signs in the app's owner (functions/owner.ts). */
  invited: ReadonlySet<string>;
  /** Who says who someone is. */
  issuer: string;
}

const GOOGLE = "https://accounts.google.com";
const NEEDED = ["GOOGLE_CLIENT_ID", "GOOGLE_CLIENT_SECRET", "ADDRESS"] as const;
const LOCAL_NAMES = new Set(["localhost", "127.0.0.1", "[::1]"]);

export const isLocalName = (hostname: string) => LOCAL_NAMES.has(hostname);

/** An address of a server without a path; null if it is anything else, or could be read on its way. */
function serverAddress(text: string): string | null {
  const url = URL.parse(text);
  if (!url || url.username || url.password || url.pathname !== "/" || url.search || url.hash) return null;
  const safe = url.protocol === "https:" || (url.protocol === "http:" && isLocalName(url.hostname));
  return safe ? url.origin : null;
}

/** A stand-in for Google, for trials: it asks for no password, so it and the app have to be on this machine alone. */
function issuerFrom(standIn: string, address: string): string {
  if (!standIn) return GOOGLE;
  if (!isLocalName(new URL(address).hostname)) throw new Error("GOOGLE_STAND_IN is for trials at localhost, not beside a public ADDRESS.");
  const url = URL.parse(standIn);
  if (!url || !isLocalName(url.hostname)) throw new Error("GOOGLE_STAND_IN has to be an address on this machine.");
  return url.origin;
}

/**
 * Null without any of the settings. Throws if they don't add up, so that a slip can't leave the app
 * open; what it says names the setting, never its value.
 */
export function readOnline(env: Record<string, string | undefined>): Online | null {
  const given = (name: string) => env[name]?.trim() ?? "";
  const missing = NEEDED.filter((name) => !given(name));
  const others = ["WHO", "INVITED", "GOOGLE_STAND_IN"].filter((name) => given(name));
  if (missing.length === NEEDED.length && !others.length) return null;
  if (missing.length) throw new Error(`To run with signing in, set ${missing.join(", ")} too.`);

  const address = serverAddress(given("ADDRESS"));
  if (!address) throw new Error("ADDRESS has to be the public address, like https://desk.example.com, without a path.");
  const who = given("WHO") || "invited";
  if (who !== "invited" && who !== "anyone") throw new Error('WHO has to be "invited" or "anyone".');
  const invited = new Set(given("INVITED").toLowerCase().split(",").map((a) => a.trim()).filter(Boolean));
  if (who === "invited" && !invited.size) throw new Error("INVITED is empty, so nobody could sign in. Set it, or WHO=anyone.");
  return { id: given("GOOGLE_CLIENT_ID"), secret: given("GOOGLE_CLIENT_SECRET"), address, who, invited, issuer: issuerFrom(given("GOOGLE_STAND_IN"), address) };
}

/**
 * Stands for who may come in. Each session keeps the one it began under, so that a change of the list
 * ends them all. Keyed, as a short list of addresses could be guessed from a plain hash.
 */
export function ruleOf({ secret, who, invited }: Online): string {
  return createHmac("sha256", secret).update(JSON.stringify([who, ...[...invited].sort()])).digest("base64url");
}
