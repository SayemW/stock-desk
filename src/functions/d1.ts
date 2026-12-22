// The part of the host's database (D1) that the functions use. A form of our own, as the host's types
// are for its whole runtime and don't go together with the browser's, which the rest of the code needs.

type Bound = string | number | null;

export interface Statement {
  bind(...values: Bound[]): Statement;
  first<T>(): Promise<T | null>;
  all<T>(): Promise<{ results: T[] }>;
  run(): Promise<{ meta: { changes: number } }>;
}

export interface Database {
  prepare(sql: string): Statement;
  /** All of them in one transaction, or none. */
  batch<T>(statements: Statement[]): Promise<{ results: T[]; meta: { changes: number } }[]>;
}

export type Row = Record<string, Bound>;
/** The rows of a single statement. */
export const rows = async (db: Database, sql: string, ...values: Bound[]) => (await db.prepare(sql).bind(...values).all<Row>()).results;
