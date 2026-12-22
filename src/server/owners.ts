import { db } from "./db.ts";

db.exec(`
  CREATE TABLE IF NOT EXISTS owner_quarters (day TEXT PRIMARY KEY, coverage INTEGER NOT NULL);
  CREATE TABLE IF NOT EXISTS owner_counts (
    day TEXT NOT NULL REFERENCES owner_quarters(day), symbol TEXT NOT NULL, funds INTEGER NOT NULL,
    PRIMARY KEY(day, symbol)
  );
`);

export function owners(symbol: string) {
  return db.prepare(`
    SELECT q.day, q.coverage, c.funds FROM owner_quarters q
    LEFT JOIN owner_counts c ON c.day = q.day AND c.symbol = ?
    ORDER BY q.day DESC
  `).all(symbol);
}

export function storeCounts(day: string, coverage: number, rows: { symbol: string; funds: number }[]) {
  if (!rows.length || !coverage) throw new Error("No matching fund positions for " + day);
  db.exec("BEGIN");
  try {
    db.prepare("INSERT INTO owner_quarters VALUES (?, ?)").run(day, coverage);
    const add = db.prepare("INSERT INTO owner_counts VALUES (?, ?, ?)");
    for (const row of rows) add.run(day, row.symbol, row.funds);
    db.exec("COMMIT");
  } catch (error) {
    db.exec("ROLLBACK");
    throw error;
  }
}
