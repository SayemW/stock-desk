// What a day's published build consists of. The app reads this first, and only then the files it names.

/** Raised when an older app couldn't use the files. */
export const MANIFEST_FORMAT = 1;

/** Prices and companies are SQLite files with that one table; ratings is JSON. */
export const FILE_KINDS = ["companies", "ratings", "prices"] as const;
export type FileKind = (typeof FILE_KINDS)[number];

export interface PublishedFile {
  kind: FileKind;
  /** Beside the manifest, gzipped. */
  name: string;
  size: number;
  sha256: string;
  /** Of what's inside. */
  rawSize: number;
  rawSha256: string;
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

const isSize = (x: unknown) => Number.isSafeInteger(x) && (x as number) > 0;
const isHash = (x: unknown) => typeof x === "string" && /^[0-9a-f]{64}$/.test(x);

function isFile(input: unknown): input is PublishedFile {
  const f = (input ?? {}) as Partial<PublishedFile>;
  // The name goes into an address and a path.
  return FILE_KINDS.includes(f.kind!) && typeof f.name === "string" && /^[a-z0-9][a-z0-9.-]*$/.test(f.name) &&
    isSize(f.size) && isSize(f.rawSize) && isHash(f.sha256) && isHash(f.rawSha256);
}

/** Null for anything but a whole manifest of the format this app knows. */
export function readManifest(input: unknown): Manifest | null {
  const m = (input ?? {}) as Partial<Manifest>;
  const dated = typeof m.day === "string" && /^\d{4}-\d\d-\d\d$/.test(m.day) && !Number.isNaN(Date.parse(m.built ?? ""));
  const counted = [m.counts?.symbols, m.counts?.prices, m.counts?.companies].every(isSize);
  if (m.format !== MANIFEST_FORMAT || !dated || !counted || !Array.isArray(m.failed) || !Array.isArray(m.files)) return null;
  const kinds = new Set(m.files.map((f) => (f as PublishedFile | null)?.kind));
  return m.files.length > 0 && m.files.every(isFile) && kinds.size === m.files.length ? (m as Manifest) : null;
}
