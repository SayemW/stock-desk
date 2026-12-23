// The kept history at the host: a database of its own (host/history/wrangler.jsonc), read and written with the
// host's own tool. It holds Yahoo's prices: nothing of it goes into a log, an artifact, a cache or the repository.
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { backSql, eveningSql, safe, together, type Evening, type Kept, type Piece } from "./history-form.ts";
import { givenSql, readGiven, type GivenDay, type GivenPiece } from "./given-days.ts";
import { ask, run } from "./host-tool.ts";

const CONFIG = ["--config", "history/wrangler.jsonc"];
const NAME = "stock-desk-history";
/** Rows read at once. The host gives 50 MB for one question at most; so many are about 5. */
const ROWS = 800;

/** `where`: "--remote" for the host, or "--local" and a folder for a try on this machine. */
export function historyAt(where: readonly string[]) {
  const rows = async <Row>(sql: string) =>
    (await ask(["d1", "execute", "HISTORY", ...CONFIG, ...where, "--command", sql]) as { results: Row[] }[]).flatMap((one) => one.results);
  const evenings = () => rows<{ made: string; day: string }>("SELECT made, day FROM evenings ORDER BY made");

  async function send(what: string, sql: string) {
    const folder = mkdtempSync(join(tmpdir(), "history-"));
    try {
      const file = join(folder, "evening.sql");
      writeFileSync(file, sql, { mode: 0o600 });
      await run({ what, args: ["d1", "execute", "HISTORY", ...CONFIG, ...where, "--yes", "--file", file] });
    } finally {
      rmSync(folder, { recursive: true, force: true });
    }
  }

  async function piecesUpTo(made: string): Promise<Piece[]> {
    const all: Piece[] = [];
    for (let after = "('', '', '', 0)"; ;) {
      const some = await rows<Piece>(`SELECT kind, name, made, part, parts, text FROM pieces WHERE (kind, name, made, part) > ${after} AND made <= '${safe(made, "made")}' ORDER BY kind, name, made, part LIMIT ${ROWS}`);
      all.push(...some);
      const last = some.at(-1);
      if (!last || some.length < ROWS) return all;
      after = `('${safe(last.kind, "name")}', '${safe(last.name, "name")}', '${safe(last.made, "made")}', ${Number(last.part)})`;
    }
  }

  return {
    evenings,
    /** Null where there is none yet. Throws if it can't be had whole. */
    async read(): Promise<Kept | null> {
      const known = await evenings(), last = known.at(-1);
      return last ? together(known, await piecesUpTo(last.made)) : null;
    },
    /** Onto `before`, as `read` gave it; null where it gave nothing, and then the evening has to bring every stock whole. */
    async write(evening: Evening, before: Kept | null) {
      const last = (await evenings()).at(-1);
      if (last && (evening.made <= last.made || evening.day < last.day)) throw new Error("There's a later evening already");
      if (before && before.made !== last?.made) throw new Error("The history has changed since it was read");
      await send("The evening", eveningSql(evening, before));
    },
    /** Days that Yahoo has lost, given from outside. */
    given: async (): Promise<GivenDay[]> => readGiven(await rows<GivenPiece>("SELECT day, part, parts, given, text FROM given_days ORDER BY day, part")),
    give: (day: GivenDay, when: string) => send("The given day", givenSql(day, when)),
    /** Takes away this evening and all after it. */
    async takeBack(made: string) {
      const known = await evenings();
      if (!known.some((e) => e.made === made)) throw new Error("There's no such evening");
      if (known[0]!.made === made) throw new Error("The oldest one has none before it to go back to");
      await send("Taking back", backSql(made));
    },
    tables: () => run({ what: "The tables of the history", args: ["d1", "migrations", "apply", "HISTORY", ...CONFIG, ...where] }),
  };
}

export const atHost = historyAt(["--remote"]);

/** Makes the database if the account has none of its name, and its tables. */
export async function create(): Promise<void> {
  const all = await ask(["d1", "list"]) as { name: string }[];
  if (all.some(({ name }) => name === NAME)) console.log("The database is there already");
  else await run({ what: "The database", args: ["d1", "create", NAME] });
  await atHost.tables();
}
