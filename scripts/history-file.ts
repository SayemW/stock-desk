// The kept history between the step that has the host's key and the one that asks Yahoo: files in a folder outside
// the checkout, for this run alone. They hold prices.
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { gunzipSync, gzipSync } from "node:zlib";
import type { Evening, Kept } from "./history-form.ts";

/** What was there before the evening, and what the evening adds. */
const FILES = { kept: "kept.gz", evening: "evening.gz" };

/** JSON knows no maps: they go as lists of pairs, marked. */
const marked = (_: string, value: unknown) => (value instanceof Map ? { map: [...value] as unknown[] } : value);
const unmarked = (_: string, value: unknown) =>
  (value && typeof value === "object" && Object.keys(value).length === 1 && Array.isArray((value as { map?: unknown }).map) ? new Map((value as { map: [unknown, unknown][] }).map) : value);

function save(folder: string, file: string, content: unknown): void {
  mkdirSync(folder, { recursive: true });
  writeFileSync(join(folder, file), gzipSync(JSON.stringify(content, marked), { level: 1 }), { mode: 0o600 });
}
const load = (folder: string, file: string): unknown =>
  existsSync(join(folder, file)) ? JSON.parse(gunzipSync(readFileSync(join(folder, file))).toString(), unmarked) : null;

export const saveKept = (folder: string, kept: Kept): void => save(folder, FILES.kept, kept);
export const loadKept = (folder: string) => load(folder, FILES.kept) as Kept | null;
export const saveEvening = (folder: string, evening: Evening): void => save(folder, FILES.evening, evening);
export const loadEvening = (folder: string) => load(folder, FILES.evening) as Evening | null;
