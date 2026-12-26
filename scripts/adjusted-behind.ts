// Companies whose newest adjusted earnings are of an older quarter than their newest report, and why: the company
// gave none this time, or there was a figure that we didn't read. Only our own words go into a log, none of a release.
import type { DatabaseSync } from "node:sqlite";
import type { ReleaseRow } from "../src/server/releases.ts";
import { daysBetween } from "../src/shared/periods.ts";
import type { AdjustedEps } from "../src/shared/types.ts";

const NEAR = 11, NAMED = 200;

/** The last day of each company's newest quarter in its reports. */
export function newestQuarters(db: DatabaseSync, wanted?: ReadonlySet<string>): Map<string, string> {
  const rows = db.prepare("SELECT symbol, json_extract(data, '$.quarters[#-1].end') AS \"end\" FROM companies WHERE data IS NOT NULL").all();
  return new Map(rows.flatMap(({ symbol, end }) => (end !== null && (!wanted || wanted.has(String(symbol))) ? [[String(symbol), String(end)] as const] : [])));
}

const WHY = { none: "gave none", unread: "not read", release: "no release found" } as const;
export interface Behind { symbol: string; /** Of the newest report. */ end: string; /** Of the newest adjusted figure. */ last: string; why: keyof typeof WHY; how: string }

/** A release without any earnings per share in its tables counts as not read: it may well have them in another form. */
function reasonOf(row: ReleaseRow | undefined): Pick<Behind, "why" | "how"> {
  if (!row || row.how === "no exhibit with a release") return { why: "release", how: row?.how ?? "" };
  if (row.adjusted.now !== null) return { why: "unread", how: "not sure: put aside beside the other quarters" };
  return { why: row.how.startsWith("no adjusted EPS in its tables") ? "none" : "unread", how: row.how };
}

/** `rows`: all quarters with a release, also those without a figure. `shown`: what the page has. */
export function behind(newest: ReadonlyMap<string, string>, shown: ReadonlyMap<string, AdjustedEps>, rows: readonly ReleaseRow[]): Behind[] {
  const of = Map.groupBy(rows, (r) => r.symbol);
  return [...shown].flatMap(([symbol, { quarters }]) => {
    const end = newest.get(symbol), last = quarters.map((q) => q.end).sort().at(-1);
    if (!end || !last || daysBetween(last, end) <= NEAR) return [];
    const row = of.get(symbol)?.find((r) => r.quarter !== null && Math.abs(daysBetween(r.quarter, end)) <= NEAR);
    return [{ symbol, end, last, ...reasonOf(row) }];
  });
}

/** How many, and the first of them by name. */
export const named = (list: readonly string[]) => `${list.length}${list.length ? ` (${list.slice(0, NAMED).join(", ")}${list.length > NAMED ? ", …" : ""})` : ""}`;

export function behindSummary(all: readonly Behind[], companies: number): string {
  const of = (why: Behind["why"]) => `  ${WHY[why]}: ${named(all.filter((b) => b.why === why).map((b) => b.symbol))}`;
  return [`Adjusted earnings older than the newest report: ${all.length} of ${companies} companies with any`, of("none"), of("unread"), of("release")].join("\n");
}

/** One line each, like those of scripts/release-quarters-share.ts. */
export const behindLines = (all: readonly Behind[]): string[] =>
  all.map((b) => [b.symbol, b.end, "adjusted", WHY[b.why], b.last, "", b.how.replaceAll(",", ";")].join(","));
