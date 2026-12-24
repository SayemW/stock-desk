// What the desktop app and its page say to each other about newer versions. The page asks with one of three words and
// nothing beside it; what comes back is one of these cases, made by the app.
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
}
