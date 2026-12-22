// The part of the host's database (Cloudflare D1) that is used here. Node's SQLite can stand in for it.
export type Value = string | number | null;
export type Row = Record<string, Value>;
export interface Statement {
  bind(...values: Value[]): Statement;
}
export interface Database {
  prepare(sql: string): Statement;
  /** One after the other, and all or nothing. */
  batch(statements: Statement[]): Promise<{ results: Row[] }[]>;
}

/** The rows of a single statement. */
export const rows = async (db: Database, sql: string, ...values: Value[]) => (await db.batch([db.prepare(sql).bind(...values)]))[0]!.results;
