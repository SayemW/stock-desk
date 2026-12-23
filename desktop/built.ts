// What build.mjs puts in: where updates come from, or null, and this version's number.
import { readSource, type Source } from "./updates.ts";

declare const UPDATES: Source | null, SEQUENCE: number;
export const source = typeof UPDATES === "undefined" ? null : readSource(UPDATES);
export const own = typeof SEQUENCE === "undefined" ? 0 : SEQUENCE;
