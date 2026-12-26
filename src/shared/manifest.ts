// What a day's published build consists of. The app reads this first, and only then the files it names.

/** Raised when an older app couldn't use the files. */
export const MANIFEST_FORMAT = 1;

/** Prices and companies are SQLite files with that one table; ratings is JSON. */
export const FILE_KINDS = ["companies", "ratings", "prices"] as const;
export type FileKind = (typeof FILE_KINDS)[number];

/** A file of a release, and what it has to be once downloaded. */
export interface Packed {
  /** Beside the manifest, gzipped. */
  name: string;
  size: number;
  sha256: string;
  /** Of what's inside. */
  rawSize: number;
  rawSha256: string;
}

export interface PublishedFile extends Packed {
  kind: FileKind;
}

export interface Manifest {
  format: typeof MANIFEST_FORMAT;
  /** The session it was built from. */
  day: string;
  /** When, as an ISO time. */
  built: string;
  /** Stocks listed, and how many of them have prices and figures (rows with the outcome "ok"). */
  counts: { symbols: number; prices: number; companies: number };
  /** Stocks whose latest prices or figures couldn't be had: they keep the ones from before. */
  failed: string[];
  files: PublishedFile[];
}

/** Each day's release has its own tag, so that its files can't change while they're downloaded. */
export const releaseTag = (day: string) => `data-${day}`;

/** The one release that all days' files go into. Nothing in it changes but these two, which are both the newest manifest. */
export const DATA_TAG = "data";
/** They're exchanged one after the other, so that one of them is always there. */
export const MANIFESTS = ["manifest.json", "manifest-spare.json"] as const;

const isSize = (x: unknown) => Number.isSafeInteger(x) && (x as number) > 0;
const isHash = (x: unknown) => typeof x === "string" && /^[0-9a-f]{64}$/.test(x);

export function isPacked(input: unknown): input is Packed {
  const f = (input ?? {}) as Partial<Packed>;
  // The name goes into an address and a path.
  return typeof f.name === "string" && /^[a-z0-9][a-z0-9.-]*$/.test(f.name) &&
    isSize(f.size) && isSize(f.rawSize) && isHash(f.sha256) && isHash(f.rawSha256);
}

const isFile = (f: unknown): f is PublishedFile => isPacked(f) && FILE_KINDS.includes((f as Partial<PublishedFile>).kind!);

function hasFiles(files: unknown): boolean {
  if (!Array.isArray(files) || files.length === 0 || !files.every(isFile)) return false;
  return new Set(files.map((f) => f.kind)).size === files.length;
}

/** Null for anything but a whole manifest of the format this app knows. */
export function readManifest(input: unknown): Manifest | null {
  const m = (input ?? {}) as Partial<Manifest>;
  const dated = /^\d{4}-\d\d-\d\d$/.test(String(m.day)) && !Number.isNaN(Date.parse(String(m.built)));
  const counted = [m.counts?.symbols, m.counts?.prices, m.counts?.companies].every(isSize);
  const whole = m.format === MANIFEST_FORMAT && dated && counted && Array.isArray(m.failed) && hasFiles(m.files);
  return whole ? (m as Manifest) : null;
}
