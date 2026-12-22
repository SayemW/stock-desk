import assert from "node:assert/strict";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { archives, ownerCounts, tables } from "../scripts/owner-counts.ts";

process.env.DATA_DIR = mkdtempSync(join(tmpdir(), "stock-desk-owners-"));
const { owners, storeCounts } = await import("../src/server/owners.ts");

test("archive selection skips incomplete sets and rolls January back to December", () => {
  const paths = tables.flatMap(t => [1, 2].map(q => `${t}/year=2026/quarter=${q}/data.parquet`));
  paths.push("SUBMISSION/year=2026/quarter=3/data.parquet");
  assert.deepEqual(archives(paths).map(q => q.day), ["2026-03-31", "2025-12-31"]);
});

test("a missing ticker is unknown and an interrupted quarter leaves no rows", () => {
  assert.deepEqual(owners("ABC"), []);
  const row = { symbol: "ABC", funds: 3 };
  storeCounts("2026-03-31", 15, [row]);
  assert.throws(() => storeCounts("2026-06-30", 20, [row, row]));
  assert.equal(owners("ABC").length, 1);
  storeCounts("2026-06-30", 20, [{ symbol: "XYZ", funds: 12 }]);
  assert.deepEqual(owners("ABC").map(r => [r.day, r.funds, r.coverage]), [
    ["2026-06-30", null, 20], ["2026-03-31", 3, 15],
  ]);
});

test("count each series once, replace amendments and reject ambiguous ticker mappings", async t => {
  const duck = await import("@duckdb/node-api").catch(() => null);
  if (!duck) return t.skip("Optional DuckDB importer unavailable");
  const conn = await duck.DuckDBConnection.create();
  t.after(() => conn.closeSync());
  await conn.run(`
    CREATE TABLE submission AS SELECT * FROM (VALUES
      ('a', '2026-06-30', 'NPORT-P', '2026-08-01'),
      ('b', '2026-06-30', 'NPORT-P', '2026-08-01'),
      ('c', '2026-06-30', 'NPORT-P', '2026-08-01'),
      ('d', '2026-06-30', 'NPORT-P', '2026-08-01'),
      ('e', '2026-06-30', 'NPORT-P/A', '2026-08-02'),
      ('f', '2026-05-31', 'NPORT-P', '2026-07-01')
    ) AS t(accession_number,report_date,sub_type,filing_date);
    CREATE TABLE fund_reported_info AS SELECT * FROM (VALUES
      ('a','S1'), ('b','S2'), ('c','S3'), ('d','S4'), ('e','S4'), ('f','S5')
    ) AS t(accession_number,series_id);
    CREATE TABLE fund_reported_holding AS SELECT *, 'EC' asset_cat, 'NS' unit, 1 balance, 'US' investment_country
    FROM (VALUES ('a',1,'123456789','Long'), ('a',2,'123456789','Long'),
      ('b',3,'123456789','Long'), ('c',4,'123456789','Long'),
      ('d',5,'123456789','Long'), ('e',6,'123456789','Short'), ('f',7,'123456789','Long')
    ) AS t(accession_number,holding_id,issuer_cusip,payoff_profile);
    CREATE TABLE identifiers(holding_id INT, identifier_ticker VARCHAR);
    INSERT INTO identifiers VALUES (1,'ABC/B'), (2,'ABC.B'), (3,'abc-b');
  `);
  const counts = async () => (await conn.runAndReadAll(ownerCounts, ["2026-06-30"])).getRowObjectsJson();
  assert.deepEqual(await counts(), [{ symbol: "ABC.B", funds: 3, coverage: 4 }]);
  await conn.run("INSERT INTO identifiers VALUES (4,'XYZ')");
  assert.deepEqual(await counts(), []);
});
