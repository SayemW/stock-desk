// Writes a day's files: one-table databases and JSON, gzipped, with their sizes and checksums.
import { createHash } from "node:crypto";
import { createReadStream, createWriteStream, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import type { DatabaseSync } from "node:sqlite";
import { Transform } from "node:stream";
import { pipeline } from "node:stream/promises";
import { createGzip } from "node:zlib";
import type { FileKind, PublishedFile } from "../src/shared/manifest.ts";

/** Passes data through, adding up its size and checksum. */
function meter() {
  const hash = createHash("sha256");
  let size = 0;
  const through = new Transform({
    transform(chunk: Buffer, _encoding, next) {
      hash.update(chunk);
      size += chunk.length;
      next(null, chunk);
    },
  });
  return { through, result: () => ({ size, sha256: hash.digest("hex") }) };
}

/** Gzips `raw` to `name` beside it, and removes it. */
async function pack(kind: FileKind, raw: string, dir: string, name: string): Promise<PublishedFile> {
  const inside = meter(), outside = meter();
  await pipeline(createReadStream(raw), inside.through, createGzip(), outside.through, createWriteStream(join(dir, name)));
  rmSync(raw);
  const { size: rawSize, sha256: rawSha256 } = inside.result();
  return { kind, name, ...outside.result(), rawSize, rawSha256 };
}

/** One table of `db` as a database of its own, with only the rows of `symbols`. */
export async function tableFile(db: DatabaseSync, table: "companies" | "prices", symbols: string[], dir: string): Promise<PublishedFile> {
  const raw = join(dir, `${table}.sqlite`);
  rmSync(raw, { force: true });
  const made = String(db.prepare("SELECT sql FROM sqlite_master WHERE type = 'table' AND name = ?").get(table)!.sql);
  db.prepare("ATTACH ? AS day").run(raw);
  try {
    db.exec(made.replace(/^CREATE TABLE\s+"?\w+"?/i, `CREATE TABLE day.${table}`));
    // In one order, so that the same data gives the same file.
    db.prepare(`INSERT INTO day.${table} SELECT * FROM main.${table} WHERE symbol IN (SELECT value FROM json_each(?)) ORDER BY symbol`)
      .run(JSON.stringify(symbols));
  } finally {
    db.exec("DETACH day");
  }
  return pack(table, raw, dir, `${table}.sqlite.gz`);
}

/**
 * Takes Yahoo's prices and share counts out of the database, and out of the file it's in. The splits stay: should a
 * stock's next download fail, its earnings per share still need them.
 */
export function withoutPrices(db: DatabaseSync): void {
  db.exec("UPDATE prices SET bars = NULL, dividends = NULL, fetched_at = 0; DELETE FROM cache WHERE key LIKE 'history:%'; DELETE FROM share_counts; VACUUM; PRAGMA wal_checkpoint(TRUNCATE)");
}

export async function jsonFile(kind: "ratings", data: unknown, dir: string): Promise<PublishedFile> {
  const raw = join(dir, `${kind}.json`);
  writeFileSync(raw, JSON.stringify(data));
  return pack(kind, raw, dir, `${kind}.json.gz`);
}
