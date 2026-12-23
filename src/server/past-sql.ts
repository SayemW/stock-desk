// What puts past days into the host's database, for `wrangler d1 execute --file`.

/** A statement may have 100 KB. */
const PART = 90_000;

/** One day in place of what there is of it. `zipped` is its file. */
export function daySql(day: string, zipped: Buffer): string {
  if (!/^\d{4}-\d\d-\d\d$/.test(day)) throw new Error("A day is written as in 2026-12-22");
  const text = zipped.toString("base64"), parts = Array.from({ length: Math.ceil(text.length / PART) }, (_, i) => text.slice(i * PART, (i + 1) * PART));
  // Base64 has no character that would end the text early.
  return [`DELETE FROM past_days WHERE day = '${day}';`, ...parts.map((part, i) => `INSERT INTO past_days VALUES ('${day}', ${i}, ${parts.length}, '${part}');`), ""].join("\n");
}

/** Days before `first` can't be shown any more. */
export const forgetSql = (first: string) => `DELETE FROM past_days WHERE day < '${first}';\n`;

/** Asks the database which days it has whole. */
export const WHOLE_DAYS = "SELECT day FROM past_days GROUP BY day HAVING count(*) = max(parts)";

/** Which of the `days` that can be shown the database lacks, by its answer to `WHOLE_DAYS`: the latest `most` of them. */
export function lackingDays(days: readonly string[], answer: unknown, most = Infinity): string[] {
  const results = (answer as { results?: { day?: unknown }[] }[])[0]?.results;
  // Anything else than its answer isn't taken for an empty database: that would send all days again.
  if (!Array.isArray(results) || !results.every((row) => typeof row.day === "string")) throw new Error("That isn't the database's answer about its past days");
  const has = new Set(results.map((row) => row.day));
  return days.filter((day) => !has.has(day)).slice(-most);
}
