// How fast and how small the app has to be online, and what the free host allows. Every test and
// measurement of speed, size and cost takes its numbers from here.
import { gzipSync } from "node:zlib";

/** Cloudflare's free plan, a day where it's an amount of use. https://developers.cloudflare.com/workers/platform/limits/ and /d1/platform/pricing/ */
export const HOST = {
  calls: 100_000,
  rowsRead: 5_000_000,
  rowsWritten: 100_000,
  files: 20_000,
  fileBytes: 25 * 1024 * 1024,
} as const;

/** How much of a limit may be used, so that a busy day or some more stocks don't reach it. */
export const SHARE = { day: 0.5, files: 0.9 } as const;

const KB = 1024;
/** The first visit up to all ratings, zipped, and how it's divided. */
export const FIRST_VISIT = 600 * KB;
export const PARTS = {
  /** Script, styles and the page itself. */
  page: 130 * KB,
  /** The table of all stocks with their figures. */
  table: 440 * KB,
  /** One stock's two years of prices and its company figures. */
  stock: 10 * KB,
  /** The S&P 500 in the same short form. */
  index: 10 * KB,
} as const;

/** In milliseconds, by the names `npm run speed` prints. */
export const TIMES: Readonly<Record<string, number>> = {
  "First page: prices drawn": 1000,
  "First page: name, ratings and years too": 1500,
  "Switch to a stock seen before: everything": 100,
  "Switch to a stock not seen yet: everything": 300,
  "Run a screen of seven rules": 50,
  "Open every stock in the table": 50,
  "Sort every stock": 50,
};

export const zipped = (data: string | Uint8Array) => gzipSync(data).length;

export interface ReadyFile { path: string; bytes: number; zipped: number }

/**
 * What is wrong with a set of files for the host, in words; empty if nothing is. `parts` tells which
 * files have a goal of their own, by their paths: each one must exist and keep to it.
 */
export function faults(files: readonly ReadyFile[], parts: Partial<Record<keyof typeof PARTS, RegExp>>): string[] {
  const found: string[] = [];
  const most = Math.floor(HOST.files * SHARE.files);
  if (files.length > most) found.push(`${files.length} files, and ${most} is the most`);
  for (const { path, bytes } of files) if (bytes > HOST.fileBytes) found.push(`${path} has ${bytes} bytes, more than the host takes`);
  for (const [part, pattern] of Object.entries(parts)) {
    const most = PARTS[part as keyof typeof PARTS], own = files.filter((f) => pattern.test(f.path));
    if (!own.length) found.push(`no file for "${part}"`);
    for (const { path, zipped: size } of own) if (size > most) found.push(`${path} has ${size} bytes zipped, and ${most} is the most for "${part}"`);
  }
  return found;
}
