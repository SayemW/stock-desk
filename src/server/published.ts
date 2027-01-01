// The data built once a day after the close and published, so that each copy of the app needn't
// ask Yahoo and SEC about every stock itself.
import { createHash } from "node:crypto";
import { createWriteStream } from "node:fs";
import { mkdir, readFile, rm } from "node:fs/promises";
import { join } from "node:path";
import { Readable, Transform } from "node:stream";
import { pipeline } from "node:stream/promises";
import { setTimeout as sleep } from "node:timers/promises";
import { createGunzip } from "node:zlib";
import { takeAdjusted } from "./adjusted-release.ts";
import { DATA_DIR, PUBLISHED, SEC, USER_AGENT } from "./config.ts";
// Makes the tables this replaces, and through it those of the prices.
import "./companies.ts";
import { db } from "./db.ts";
import { HttpError } from "./fetch.ts";
import { takeFound, type Found } from "./found-splits.ts";
import type { Ranks } from "./measures.ts";
import { noteReady } from "./ready-times.ts";
import { swapTables, type Incoming } from "./swap.ts";
import { lastClosedSession, sessionBefore } from "../shared/calendar.ts";
import { missingDay } from "../shared/due.ts";
import { readPublished } from "../shared/published-groups.ts";
import { DATA_TAG, MANIFESTS, readManifest, type FileKind, type Manifest, type Packed } from "../shared/manifest.ts";

db.exec(`CREATE TABLE IF NOT EXISTS published (
  id INTEGER PRIMARY KEY CHECK (id = 1), day TEXT NOT NULL, built TEXT NOT NULL, kinds TEXT NOT NULL, ratings TEXT
)`);

export interface PublishedState {
  /** The session the data in use was built from. */
  day: string;
  built: string;
  kinds: FileKind[];
}

/** The published data in use; null while there has been none. */
export function publishedState(): PublishedState | null {
  const row = db.prepare("SELECT day, built, kinds FROM published").get();
  return row ? { day: String(row.day), built: String(row.built), kinds: JSON.parse(String(row.kinds)) as FileKind[] } : null;
}

/** Null unless both kinds of rating are there, for the same day: one without the other can't be combined. */
function readRanks(input: unknown): Ranks | null {
  const { prices, grades, groups: published } = (input ?? {}) as Partial<Omit<Ranks, "groups">> & { groups?: unknown };
  const whole = prices?.ratings && prices.prior && grades?.ranks && grades.unrated && grades.strength?.combined;
  if (!whole || grades.strength!.date !== prices.date) return null;
  const groups = readPublished(published);
  return { prices, grades, ...(groups && { groups }) };
}

/** How long after the close a day's build may take before it counts as missed, in minutes. */
const SETTLE = 6 * 60;
/** A build missed now and then is no reason for every copy of the app to ask SEC itself. */
const MISSED = 2;

/** The session `missed` before the newest whose build should be out by now. */
function due(now: number, missed: number): string {
  let day = lastClosedSession(now, SETTLE);
  for (let i = 0; i < missed; i++) day = sessionBefore(day);
  return day;
}

/**
 * Whether published data of this kind is recent enough to need no download of our own. A stock's
 * split after the build is put on its figures where they're read (`later-splits.ts`).
 */
export function covered(kind: FileKind, now = Date.now()): boolean {
  const state = PUBLISHED ? publishedState() : null;
  return state !== null && state.kinds.includes(kind) && state.day >= due(now, MISSED);
}

/** The day of the company figures in use where a newer one should be out; null when there's nothing to say. */
export function lateSince(now = Date.now()): string | null {
  const state = publishedState();
  // Older still, and our own download has taken over, unless there is none.
  return state && (!SEC || covered("companies", now)) && missingDay(state.day, now) ? state.day : null;
}

let parsed: { built: string; ranks: Ranks | null } | null = null;

/** The published ratings while they are recent, read once for each build; null without any. */
export function publishedRanks(now = Date.now()): Ranks | null {
  const state = covered("ratings", now) ? publishedState() : null;
  if (!state) return null;
  if (parsed?.built !== state.built) {
    const row = db.prepare("SELECT ratings FROM published").get();
    parsed = { built: state.built, ranks: row?.ratings ? readRanks(JSON.parse(String(row.ratings))) : null };
  }
  return parsed.ranks;
}

export async function request(path: string, timeout: number): Promise<Response> {
  const url = `${PUBLISHED}/${path}`;
  const res = await fetch(url, { headers: { "user-agent": USER_AGENT }, signal: AbortSignal.timeout(timeout) });
  if (!res.ok) throw new HttpError(res.status, `${new URL(url).host} answered ${res.status}`);
  return res;
}

/** Lets a stream through while it is no longer than announced, and at its end checks that it is what was. */
function verify(what: string, size: number, sha256: string): Transform {
  const hash = createHash("sha256");
  let seen = 0;
  return new Transform({
    transform(chunk: Buffer, _encoding, done) {
      seen += chunk.length;
      hash.update(chunk);
      done(seen > size ? new Error(`${what} is longer than announced`) : null, chunk);
    },
    flush(done) {
      done(seen === size && hash.digest("hex") === sha256 ? null : new Error(`${what} isn't what was announced`));
    },
  });
}

/** Downloads and unpacks a file of a release, and makes sure that it's the one announced. */
export async function fetchFile(tag: string, file: Packed, path: string): Promise<string> {
  const res = await request(`download/${tag}/${file.name}`, 30 * 60_000);
  if (!res.body) throw new Error(`${file.name} came empty`);
  await pipeline(
    Readable.from(res.body),
    verify(file.name, file.size, file.sha256),
    createGunzip(),
    verify(`What's in ${file.name}`, file.rawSize, file.rawSha256),
    createWriteStream(path),
  );
  return path;
}

async function apply(manifest: Manifest, folder: string): Promise<void> {
  const tables: Incoming[] = [];
  let ratings: string | null = null, adjusted: unknown;
  for (const file of manifest.files) {
    const path = await fetchFile(DATA_TAG, file, join(folder, file.kind));
    if (file.kind === "ratings") {
      ratings = await readFile(path, "utf8");
      const { adjusted: earnings, ...read } = JSON.parse(ratings) as { found?: Partial<Found>; adjusted?: unknown };
      if (!readRanks(read)) throw new Error("the published ratings aren't whole");
      takeFound(read.found);
      // They have a table of their own, and are most of the file.
      adjusted = earnings;
      ratings = JSON.stringify(read);
    } else {
      tables.push({ table: file.kind, path, rows: manifest.counts[file.kind] });
    }
  }
  const kinds = JSON.stringify(manifest.files.map((f) => f.kind));
  await swapTables(tables, () => {
    takeAdjusted(adjusted);
    db.prepare("INSERT OR REPLACE INTO published (id, day, built, kinds, ratings) VALUES (1, ?, ?, ?, ?)")
      .run(manifest.day, manifest.built, kinds, ratings);
  });
}

/** Between tries for the manifest: a moment offline mustn't start an hour of downloads of our own. */
const WAITS = [10_000, 40_000];

/** One of the two manifests, as it came; null without either. While one is exchanged the other is there. */
async function manifestNow(): Promise<unknown> {
  for (const name of MANIFESTS) {
    try {
      return await (await request(`download/${DATA_TAG}/${name}`, 30_000)).json();
    } catch (error) {
      if (!(error instanceof HttpError && error.status === 404)) throw error;
    }
  }
  return null;
}

/** The newest build's manifest as it came; null where none can be had, which changes nothing. */
async function newest(waits: readonly number[]): Promise<unknown> {
  for (let attempt = 0; ; attempt++) {
    try {
      const found = await manifestNow();
      // Without any data yet it's worth asking again before a download of our own begins.
      if (found !== null || publishedState() || attempt >= waits.length) return found;
      await sleep(waits[attempt]);
    } catch (error) {
      if (attempt >= waits.length) throw error;
      await sleep(waits[attempt]);
    }
  }
}

async function update(waits: readonly number[]): Promise<boolean> {
  const latest = await newest(waits);
  if (latest === null) return false;
  const manifest = readManifest(latest);
  if (!manifest) throw new Error("the newest build is of a kind this version can't read; updating the app may help");
  const have = publishedState();
  if (have && Date.parse(manifest.built) <= Date.parse(have.built)) return false;
  const folder = join(DATA_DIR, "incoming");
  await rm(folder, { recursive: true, force: true });
  await mkdir(folder, { recursive: true });
  try {
    await apply(manifest, folder);
  } finally {
    await rm(folder, { recursive: true, force: true });
  }
  noteReady("figures", manifest.day);
  console.log(`Published data of ${manifest.day} is in use.`);
  return true;
}

let running: Promise<boolean> | null = null;

/** What to say of a company while nothing published is here yet, as at the very first start; null once it is. */
export function untilPublished(): string | null {
  if (publishedState()) return null;
  if (running) return "Getting the company's figures…";
  return `The companies' figures haven't been downloaded yet.${PUBLISHED && " The app tries again by itself."}`;
}

/**
 * Takes the newest published data if it's newer than what is here; true if anything changed.
 * Whatever goes wrong, what was here stays as it was, and the next call tries again.
 */
export function updatePublished(waits = WAITS): Promise<boolean> {
  if (!PUBLISHED) return Promise.resolve(false);
  running ??= update(waits)
    .catch((error: unknown) => {
      console.error("Kept the data there was; couldn't use the published:", (error as Error).message);
      return false;
    })
    .finally(() => { running = null; });
  return running;
}
