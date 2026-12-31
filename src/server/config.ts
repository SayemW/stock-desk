import { mkdirSync } from "node:fs";
import { resolve } from "node:path";
import { readOnline } from "./online.ts";

export const PORT = Number(process.env.PORT ?? 4600);
export const HOST = process.env.HOST ?? "127.0.0.1";
export const DATA_DIR = resolve(process.env.DATA_DIR ?? "data");
/**
 * SEC asks automated clients to say who to contact, and refuses some requests that don't.
 * Optional: whoever runs the app may set their own address. It is sent to SEC only.
 */
export const SEC_CONTACT = process.env.SEC_CONTACT ?? "";
/** False with SEC=0: SEC is asked for nothing, and the companies' figures are the published ones, however old. */
export const SEC = process.env.SEC !== "0";
export const USER_AGENT = "stock-desk/0.1";
/** False with BULK=0: nothing is downloaded for all stocks, and what's stored is what there is. */
export const BULK = process.env.BULK !== "0";
/**
 * Where the daily build is published: the project's releases on GitHub. PUBLISHED=0 leaves it out,
 * and the app then downloads everything itself.
 */
const RELEASES = "https://github.com/SayemW/stock-desk/releases";
export const PUBLISHED = process.env.PUBLISHED === "0" ? "" : (process.env.PUBLISHED ?? RELEASES).replace(/\/+$/, "");
/** The settings for a public address where people sign in; null for the app on one's own computer. */
export const ONLINE = readOnline(process.env);

mkdirSync(DATA_DIR, { recursive: true });
