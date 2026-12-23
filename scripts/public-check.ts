// Whether a folder holds what may be published and nothing else: before it is handed to a job without the host's key,
// as an artifact is public, and once more before the release. Of what it finds it says the place and never the value.
//   node scripts/public-check.ts OUT_DIR
import { mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { gunzipSync } from "node:zlib";
import { companyRow, manifest, ratings } from "./public-form.ts";

const FILES = ["companies.sqlite.gz", "manifest.json", "ratings.json.gz"];

function json(bytes: Buffer, name: string, check: typeof ratings): string[] {
  let read: unknown;
  try {
    read = JSON.parse(bytes.toString());
  } catch {
    return [`${name} can't be read`];
  }
  return check(read, name);
}

/** The table is the only one, and nothing lies in the file that was deleted from it. */
function companies(bytes: Buffer): string[] {
  const folder = mkdtempSync(join(tmpdir(), "public-")), file = join(folder, "companies.sqlite");
  try {
    writeFileSync(file, bytes);
    const db = new DatabaseSync(file, { readOnly: true });
    try {
      const inside = db.prepare("SELECT name FROM sqlite_master WHERE sql IS NOT NULL").all().map((r) => String(r.name));
      if (inside.join() !== "companies") return ["companies.sqlite holds something beside its table"];
      if (Number(db.prepare("PRAGMA freelist_count").get()!.freelist_count)) return ["companies.sqlite has room that isn't cleared"];
      return [...db.prepare("SELECT * FROM companies").iterate()].flatMap((row) => companyRow(row, "companies"));
    } finally {
      db.close();
    }
  } catch {
    return ["companies.sqlite can't be read"];
  } finally {
    rmSync(folder, { recursive: true, force: true });
  }
}

const unzipped = (path: string): Buffer | null => {
  try {
    return gunzipSync(readFileSync(path));
  } catch {
    return null;
  }
};

/** What is wrong with the folder, each thing once and with how often; empty where all of it may be published. */
export function strange(folder: string): string[] {
  const there = readdirSync(folder).sort();
  if (there.join() !== FILES.join()) return [`Not just ${FILES.join(", ")} in the folder, but ${there.length} files`];
  const table = unzipped(join(folder, FILES[0]!)), rated = unzipped(join(folder, FILES[2]!));
  const found = [
    ...json(readFileSync(join(folder, FILES[1]!)), "manifest", manifest),
    ...(table ? companies(table) : ["companies.sqlite.gz can't be unpacked"]), ...(rated ? json(rated, "ratings", ratings) : ["ratings.json.gz can't be unpacked"]),
  ];
  return [...Map.groupBy(found, (one) => one)].map(([one, all]) => (all.length > 1 ? `${one} (${all.length} times)` : one));
}

if (import.meta.main) {
  const [folder] = process.argv.slice(2);
  if (!folder) throw new Error("Say which folder to look through");
  const wrong = strange(folder);
  if (wrong.length) throw new Error(`This mustn't be published:\n- ${wrong.slice(0, 20).join("\n- ")}`);
  console.log("Only what may be published is in there.");
}
