// The host's database for tests: the same calls over Node's SQLite, with the tables of `migrations/` or another folder.
import { readdirSync, readFileSync } from "node:fs";
import { DatabaseSync, type SQLInputValue } from "node:sqlite";
import type { Database, Statement } from "../src/functions/d1.ts";

/** `asked` gets each statement that is run. */
export function testD1({ asked = [] as string[], folder = "migrations" } = {}): { d1: Database; sqlite: DatabaseSync } {
  const sqlite = new DatabaseSync(":memory:");
  for (const file of readdirSync(folder).filter((f) => f.endsWith(".sql")).sort()) sqlite.exec(readFileSync(`${folder}/${file}`, "utf8"));

  const runs = new WeakMap<Statement, () => { results: unknown[]; meta: { changes: number } }>();
  function statement(sql: string, values: SQLInputValue[] = []): Statement {
    const now = () => {
      asked.push(sql);
      const prepared = sqlite.prepare(sql), before = Number(sqlite.prepare("SELECT total_changes() n").get()!.n);
      const results = prepared.all(...values);
      return { results, meta: { changes: Number(sqlite.prepare("SELECT total_changes() n").get()!.n) - before } };
    };
    const made: Statement = {
      bind: (...given) => statement(sql, given),
      first: async <T>() => (now().results[0] ?? null) as T | null,
      all: async <T>() => ({ results: now().results as T[] }),
      run: async () => now(),
    };
    runs.set(made, now);
    return made;
  }

  const batch = async <T>(statements: Statement[]) => {
    sqlite.exec("BEGIN");
    try {
      const all = statements.map((s) => runs.get(s)!() as { results: T[]; meta: { changes: number } });
      sqlite.exec("COMMIT");
      return all;
    } catch (error) {
      sqlite.exec("ROLLBACK");
      throw error;
    }
  };
  return { d1: { prepare: (sql) => statement(sql), batch }, sqlite };
}

/**
 * Where a statement goes through a whole table, by the database's own plan. Not counted: what was sent along
 * (`j`), a row just worked out (`old`), and the index that has only the alerts, which are all read together.
 */
export const wholeTables = (sqlite: DatabaseSync, sql: string): string[] =>
  sqlite.prepare(`EXPLAIN QUERY PLAN ${sql}`).all().map((r) => String(r.detail))
    .filter((line) => line.startsWith("SCAN") && !/^SCAN (old|new|j|CONSTANT ROW|own USING .*own_alerts)/.test(line));
