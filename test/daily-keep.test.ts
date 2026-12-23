// The step that clears the store before it is kept, run as the workflows run it.
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { test } from "node:test";

const run = (folder: string, ...what: string[]) =>
  execFileSync(process.execPath, ["--disable-warning=ExperimentalWarning", ...what], { env: { PATH: process.env.PATH, DATA_DIR: folder }, stdio: "pipe" });

test("a store with releases alone is kept too, and what was read stays in it", () => {
  const folder = mkdtempSync(join(tmpdir(), "stock-desk-"));
  // As scripts/releases-all.ts leaves it: with the tables of what it uses, and no others.
  run(folder, "--input-type=module", "-e", `await import("${new URL("../src/server/adjusted.ts", import.meta.url).href}");
    const { db } = await import("${new URL("../src/server/db.ts", import.meta.url).href}");
    db.exec("INSERT INTO adjusted VALUES ('AAA', 1, '', '{}', 0); INSERT INTO release_statements VALUES ('a', x'00')")`);
  run(folder, "scripts/daily-keep.ts");
  const db = new DatabaseSync(join(folder, "stock-desk.sqlite"), { readOnly: true });
  for (const table of ["adjusted", "release_statements"]) assert.equal(db.prepare(`SELECT count(*) n FROM ${table}`).get()!.n, 1, table);
});
