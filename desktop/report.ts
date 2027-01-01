// Sends a bug report from the app to the website's one open door, which has GitHub open an issue with it. The address is
// in report-to.json, put in by build.mjs: with null there the page offers GitHub's own form instead.
import { areDetails, faultOf, type Report } from "../src/shared/report.ts";

declare const REPORT_TO: string | null;

/** The door, below an address like https://desk.example.com; null for anything else. */
export function doorOf(to: unknown): string | null {
  const url = typeof to === "string" ? URL.parse(to) : null;
  return url?.protocol === "https:" && url.origin === to ? `${url.origin}/report` : null;
}

/** What stands in report-to.json. It says nothing of the text where that's wrong: the address isn't for a log. */
export function readTo(text: string): string | null {
  let to: unknown;
  try { to = JSON.parse(text); } catch { /* As with anything else that isn't an address. */ }
  if (to === null || doorOf(to)) return to as string | null;
  throw new Error("desktop/report-to.json isn't null or an address like \"https://desk.example.com\", in quotes and without a slash at the end");
}
export const door = doorOf(typeof REPORT_TO === "undefined" ? null : REPORT_TO);

const NAMES: Partial<Record<NodeJS.Platform, string>> = { darwin: "Mac", win32: "Windows" };
export const nameOf = (platform: NodeJS.Platform, version: string) => `${NAMES[platform] ?? "Linux"} app ${version}`;

/** Null once it's taken, else why not. What the page hands over is looked at again, and only its three texts go out. */
export async function sendReport(to: string | null, given: unknown, ask: (address: string, init: RequestInit) => Promise<Response>): Promise<string | null> {
  const { observed, expected, details } = (given ?? {}) as Partial<Record<keyof Report, unknown>>;
  if (!to || typeof observed !== "string" || typeof expected !== "string" || typeof details !== "string" || !areDetails(details)) return "That didn't work.";
  const fault = faultOf({ observed, expected }, new URL(to).hostname);
  if (fault) return fault;
  try {
    const response = await ask(to, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ observed, expected, details }), redirect: "error", credentials: "omit", signal: AbortSignal.timeout(30_000) });
    if (response.ok) return null;
    const { error } = await response.json().catch(() => ({})) as { error?: unknown };
    return typeof error === "string" ? error.slice(0, 300) : "That didn't work. Please try again.";
  } catch {
    return "No connection.";
  }
}
