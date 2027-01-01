// Puts whole tables from downloaded SQLite files in place of the app's own, all of them or none.
import { DatabaseSync } from "node:sqlite";
import { setTimeout as sleep } from "node:timers/promises";
import { countable, db } from "./db.ts";
import { letThrough } from "./give-way.ts";

/** The only tables ever replaced: lists and anything else of the user's stay out of reach. */
export type SwapTable = "companies" | "prices";

export interface Incoming {
  table: SwapTable;
  /** A SQLite file holding that table. */
  path: string;
  /** How many of its rows must have data. */
  rows: number;
}

/** Rows copied between two chances for requests to be answered. */
const BATCH = 100;
/** Fewer than this share of the stocks held now means something went wrong where the file was made. */
const ENOUGH = 0.9;

/** Not in files made before these were kept. They stay empty until the next ones. */
const NEWER = new Set(["older", "was_cut"]);

const staged = (table: SwapTable) => `${table}_incoming`;
const replaced = (table: SwapTable) => `${table}_outgoing`;
const countOk = (table: SwapTable) => Number(db.prepare(`SELECT count(*) AS n FROM ${table} WHERE outcome = 'ok'`).get()!.n);
const columnsOf = (from: DatabaseSync, table: string) => from.prepare(`PRAGMA table_info(${table})`).all().map((c) => String(c.name));

function inTransaction(work: () => void): void {
  db.exec("BEGIN IMMEDIATE");
  try {
    work();
    db.exec("COMMIT");
  } catch (error) {
    db.exec("ROLLBACK");
    throw error;
  }
}

/** An empty table beside the one in use, the same in every column and key. */
function makeStaged(table: SwapTable): void {
  const sql = String(db.prepare("SELECT sql FROM sqlite_master WHERE type = 'table' AND name = ?").get(table)!.sql);
  db.exec(sql.replace(/^CREATE TABLE\s+"?\w+"?/i, `CREATE TABLE ${staged(table)}`));
  countable(table, staged(table));
}

async function stage({ table, path, rows }: Incoming): Promise<void> {
  makeStaged(table);
  let have = 0;
  const file = new DatabaseSync(path, { readOnly: true });
  try {
    const has = new Set(columnsOf(file, table));
    const columns = columnsOf(db, table).filter((c) => has.has(c) || !NEWER.has(c)), missing = columns.filter((c) => !has.has(c));
    if (missing.length) throw new Error(`The published ${table} have no ${missing.join(", ")}`);
    const insert = db.prepare(`INSERT INTO ${staged(table)} (${columns.join(", ")}) VALUES (${columns.map(() => "?").join(", ")})`);
    const source = file.prepare(`SELECT ${columns.join(", ")} FROM ${table}`).iterate();
    for (let more = true; more; await letThrough()) {
      inTransaction(() => {
        for (let i = 0; i < BATCH && more; i++) {
          const next = source.next();
          if (next.done) more = false;
          else {
            insert.run(...columns.map((c) => next.value[c]!));
            if (next.value.outcome === "ok") have++;
          }
        }
      });
    }
  } finally {
    file.close();
  }
  if (have !== rows) throw new Error(`The published ${table} have ${have} stocks, not the ${rows} announced`);
  const now = countOk(table);
  if (have < now * ENOUGH) throw new Error(`The published ${table} have ${have} stocks, against ${now} here`);
}

/**
 * Working out the ratings reads for a while, and must see one day to the end. SQLite drops no table
 * while anything is being read, so work that starts by dropping one waits for its turn.
 */
async function whenFree(work: () => void, wait = 250, tries = 480): Promise<void> {
  for (let attempt = 1; ; attempt++) {
    try {
      return inTransaction(work);
    } catch (error) {
      if (!/locked/i.test((error as Error).message) || attempt >= tries) throw error;
      await sleep(wait);
    }
  }
}

/** Empties a table bit by bit before dropping it: dropping all the prices at once takes seconds. */
async function discard(name: string): Promise<void> {
  if (!db.prepare("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = ?").get(name)) return;
  const some = db.prepare(`DELETE FROM ${name} WHERE rowid IN (SELECT rowid FROM ${name} LIMIT ${BATCH})`);
  while (some.run().changes) await letThrough();
  await whenFree(() => db.exec(`DROP TABLE ${name}`));
}

/** `also` runs in the same transaction, for what must change together with the tables. */
export async function swapTables(incoming: Incoming[], also: () => void): Promise<void> {
  const tables = incoming.map((i) => i.table);
  // Left behind if the app was stopped halfway.
  const clear = async () => {
    for (const table of tables) for (const name of [staged(table), replaced(table)]) await discard(name);
  };
  await clear();
  try {
    for (const one of incoming) await stage(one);
    // Renaming alone would go ahead under a reader, whose rows would then be cleared. Dropping this
    // comes first, and is refused before anything has changed: undoing a change would stop the reader.
    db.exec("CREATE TABLE IF NOT EXISTS nobody_reading (x)");
    await whenFree(() => {
      db.exec("DROP TABLE nobody_reading");
      for (const table of tables) {
        db.exec(`ALTER TABLE ${table} RENAME TO ${replaced(table)}; ALTER TABLE ${staged(table)} RENAME TO ${table}`);
      }
      also();
    });
  } finally {
    // The swap itself has succeeded or failed by now; what can't be cleared waits for the next one.
    await clear().catch((error: unknown) => console.error("Couldn't clear old data yet:", (error as Error).message));
  }
}
