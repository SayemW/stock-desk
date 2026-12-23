// What the daily build takes over from the long run.
import assert from "node:assert/strict";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { test } from "node:test";
import { takeOver } from "../scripts/releases-store.ts";

const ADJUSTED = "CREATE TABLE adjusted (symbol TEXT PRIMARY KEY, reader TEXT, latest TEXT, data TEXT, checked_at INTEGER)";
const STATEMENTS = "CREATE TABLE release_statements (url TEXT PRIMARY KEY, tables BLOB NOT NULL) WITHOUT ROWID";

test("readings and the releases' tables come along, and nothing that is there already is put over", () => {
  const file = join(mkdtempSync(join(tmpdir(), "store-")), "long.db"), long = new DatabaseSync(file), daily = new DatabaseSync(":memory:");
  long.exec(`${ADJUSTED}; INSERT INTO adjusted VALUES ('AAPL', '1', 'x', 'long', 1), ('MSFT', '1', 'x', 'long', 1)`);
  daily.exec(`${ADJUSTED}; INSERT INTO adjusted VALUES ('AAPL', '1', 'y', 'daily', 2)`);
  assert.equal(takeOver(file, daily), 1, "a long run that kept no tables");
  assert.equal(daily.prepare("SELECT 1 FROM sqlite_master WHERE name = 'release_statements'").get(), undefined);

  long.exec(`${STATEMENTS}; INSERT INTO release_statements VALUES ('a', x'01'), ('b', x'02')`);
  long.close();
  assert.equal(takeOver(file, daily), 0);
  daily.exec("UPDATE release_statements SET tables = x'09' WHERE url = 'a'");
  takeOver(file, daily);
  assert.deepEqual(daily.prepare("SELECT url, hex(tables) t FROM release_statements ORDER BY url").all().map((r) => `${r.url} ${r.t}`), ["a 09", "b 02"]);
  assert.deepEqual(daily.prepare("SELECT symbol, data FROM adjusted ORDER BY symbol").all().map((r) => `${r.symbol} ${r.data}`), ["AAPL daily", "MSFT long"]);
});

test("a company that a later long run has read once more is taken over again, by the same reader or a newer one", () => {
  const file = join(mkdtempSync(join(tmpdir(), "store-")), "long.db"), long = new DatabaseSync(file), daily = new DatabaseSync(":memory:");
  const row = (symbol: string, reader: number, at: number) => `('${symbol}', ${reader}, 'x', '${reader} of ${at}', ${at})`;
  const table = ADJUSTED.replace("reader TEXT", "reader INTEGER");
  daily.exec(`${table}; INSERT INTO adjusted VALUES ${row("LATER", 1, 5)}, ${row("SAME", 1, 5)}, ${row("BEFORE", 1, 5)}, ${row("OLD", 2, 5)}`);
  long.exec(`${table}; INSERT INTO adjusted VALUES ${row("LATER", 1, 9)}, ${row("SAME", 1, 5)}, ${row("BEFORE", 1, 3)}, ${row("OLD", 1, 9)}`);
  long.close();
  assert.equal(takeOver(file, daily), 1);
  assert.deepEqual(daily.prepare("SELECT symbol, data FROM adjusted ORDER BY symbol").all().map((r) => `${r.symbol} ${r.data}`), ["BEFORE 1 of 5", "LATER 1 of 9", "OLD 2 of 5", "SAME 1 of 5"]);
});
