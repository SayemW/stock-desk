// What the desktop app and its page say to each other about newer versions. The page asks with one of three words and
// nothing beside it; what comes back is one of these cases, made by the app. And how it hands over a bug report.
import type { Report } from "./report.ts";

export interface AppUpdate {
  /** The one that runs. */
  version: string;
  /** Whether this package looks for updates at all. */
  looks: boolean;
  what: "nothing yet" | "looking" | "newest" | "getting" | "ready" | "offline" | "no room" | "refused" | "failed";
  /** The newer one's, where it's known: digits and dots. */
  next?: string;
  /** Of the download, 0 to 100. */
  percent?: number;
}

/** What the app puts into its page. Not there in a browser. */
export interface AppBridge {
  look(): Promise<AppUpdate>;
  restart(): Promise<void>;
  howFar(): Promise<AppUpdate>;
  /** Whether this package can send a bug report, and what stands in one for the app, like "Mac app 0.4.0". */
  reports(): Promise<{ open: boolean; name: string }>;
  /** Null once GitHub has taken it, else why not. */
  report(report: Report): Promise<string | null>;
}
