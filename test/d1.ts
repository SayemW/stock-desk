// Node's SQLite in the place of the host's database, with all migrations made.
import { readdirSync, readFileSync } from "node:fs";
import { DatabaseSync } from "node:sqlite";
import type { Database, Row, Statement, Value } from "../src/functions/d1.ts";

interface Bound extends Statement { sql: string; values: Value[] }
const statement = (sql: string, values: Value[] = []): Bound => ({ sql, values, bind: (...given) => statement(sql, given) });

/** `asked` gets each statement run. */
export function madeUp(asked: (sql: string) => void = () => {}): Database & { sqlite: DatabaseSync } {
  const sqlite = new DatabaseSync(":memory:");
  for (const file of readdirSync("migrations").sort()) sqlite.exec(readFileSync(`migrations/${file}`, "utf8"));
  return {
    sqlite,
    prepare: (sql) => statement(sql),
    async batch(statements) {
      sqlite.exec("BEGIN");
      try {
        const results = (statements as Bound[]).map(({ sql, values }) => {
          asked(sql);
          return { results: sqlite.prepare(sql).all(...values) as Row[] };
        });
        sqlite.exec("COMMIT");
        return results;
      } catch (error) {
        sqlite.exec("ROLLBACK");
        throw error;
      }
    },
  };
}
