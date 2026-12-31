// A page in a real browser, by Playwright: for `npm run speed` and the tests of the page.
import { accessSync, constants } from "node:fs";
import { delimiter, join } from "node:path";
import { chromium, type Page as Tab } from "playwright-core";

export interface Page {
  /** Playwright's own page, for clicks, keys and what else it can do. */
  tab: Tab;
  open(url: string): Promise<void>;
  /** Runs a function's body in the page, which may await, and returns its answer. */
  run<T>(body: string): Promise<T>;
  /** Milliseconds of processor time the page's main thread has used, which a busy computer barely changes. */
  worked(): Promise<number>;
  /** From here on, a line of so many megabits a second with that delay, and a processor so many times slower. */
  slow(line: { megabits: number; delay: number; processor: number }): Promise<void>;
  /** Empties the browser's cache, and starts counting anew what `fetched` tells. */
  forget(): Promise<void>;
  /** Requests answered since then, and their bytes as they came over the line. */
  fetched(): { requests: number; bytes: number };
  /** Errors nothing in the page caught. */
  errors: string[];
  close(): Promise<void>;
}

/** Chrome or Chromium as it's installed here: Playwright's own download isn't needed. BROWSER names another. */
function installed(): string {
  const names = process.env.BROWSER ? [process.env.BROWSER] : ["chromium", "google-chrome", "chromium-browser", "chrome"];
  const places = names.flatMap((name) => (name.includes("/") ? [name] : (process.env.PATH ?? "").split(delimiter).map((folder) => join(folder, name))));
  const found = places.find((place) => {
    try {
      accessSync(place, constants.X_OK);
      return true;
    } catch {
      return false;
    }
  });
  if (!found) throw new Error(`No browser found (${names.join(", ")}). BROWSER can name one`);
  return found;
}

export async function openBrowser(width: number, height: number): Promise<Page> {
  const browser = await chromium.launch({ executablePath: installed(), chromiumSandbox: false });
  const tab = await browser.newPage({ viewport: { width, height } });
  // What Playwright has no call of its own for.
  const tools = await tab.context().newCDPSession(tab);
  await tools.send("Network.enable");
  await tools.send("Performance.enable", { timeDomain: "threadTicks" });
  // The page opens a stream at Yahoo by itself; nothing here is to depend on that.
  await tab.routeWebSocket(/yahoo/, (socket) => socket.close());
  const errors: string[] = [], fetched = { requests: 0, bytes: 0 };
  tab.on("pageerror", (error) => errors.push(error.stack ?? error.message));
  tools.on("Network.loadingFinished", ({ encodedDataLength }) => {
    fetched.requests++;
    fetched.bytes += encodedDataLength;
  });
  return {
    tab,
    errors,
    fetched: () => ({ ...fetched }),
    async slow({ megabits, delay, processor }) {
      const bytes = (megabits * 1_000_000) / 8;
      await tools.send("Network.emulateNetworkConditions", { offline: false, latency: delay, downloadThroughput: bytes, uploadThroughput: bytes });
      await tools.send("Emulation.setCPUThrottlingRate", { rate: processor });
    },
    async forget() {
      await tools.send("Network.clearBrowserCache");
      Object.assign(fetched, { requests: 0, bytes: 0 });
    },
    async open(url) {
      // Not until everything has loaded: what is timed begins before that.
      await tab.goto(url, { waitUntil: "commit" });
    },
    run: <T>(body: string) => tab.evaluate<T>(`(async () => { ${body} })()`),
    async worked() {
      const { metrics } = await tools.send("Performance.getMetrics");
      return 1000 * (metrics.find((m) => m.name === "TaskDuration")?.value ?? NaN);
    },
    close: () => browser.close(),
  };
}
