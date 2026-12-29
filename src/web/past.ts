// The past day the whole page shows, or none. Every question to the server goes by it (see api.ts), so
// that no part of the page can show today's figures beside another day's.

let shown: string | null = null;
let leaving = new AbortController();

/** YYYY-MM-DD while the page shows a past day, null while it shows the latest. */
export const pastDay = () => shown;
export function setPastDay(day: string | null) {
  if (day === shown) return;
  shown = day;
  leaving.abort();
  leaving = new AbortController();
}
/** Aborted once the page shows another day. */
export const untilMoved = () => leaving.signal;

/** Not about any day, or about today whatever the page shows: alerts keep watching today's prices. */
const UNDATED = new Set(["watch", "search", "measures", "status", "scores", "alert-quotes", "alert-check", "unlisted", "past"]);
/** What the server can also answer as of a past day. */
const DATED = new Set(["ratings", "screen", "values", "market", "reports", "row", "company", "history", "financials", "rated"]);

const nameOf = (path: string) => /^[a-z-]*/.exec(path)![0];
export const isDated = (path: string) => !UNDATED.has(nameOf(path));

/** The address to ask on a day. What isn't known for a past day can't be asked, whoever tries. */
export function dated(path: string, day: string | null): string {
  if (!day || !isDated(path)) return path;
  if (!DATED.has(nameOf(path))) throw new Error("This can't be shown for a past day.");
  return `${path}${path.includes("?") ? "&" : "?"}day=${day}`;
}

/** What follows the # in the page's address. */
export const addressOf = (symbol: string, day = shown) => (day ? `${symbol}@${day}` : symbol);

export function readAddress(hash: string): { symbol: string; day: string | null } {
  const [symbol = "", day] = decodeURIComponent(hash.replace(/^#/, "")).toUpperCase().split("@");
  return { symbol, day: day && /^\d{4}-\d\d-\d\d$/.test(day) ? day : null };
}
